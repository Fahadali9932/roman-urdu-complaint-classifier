/**
 * AWAAZ-E-AWAM (آوازِ عوام) — Case Operations Service Implementation
 * Production-ready server-paged service supporting incident cases, memberships,
 * filtering, search, area rollups, and atomic idempotent bulk acceptance.
 */

import type {
  DepartmentId,
  IncidentCaseSummary,
  CaseReportRow,
  CaseActivityEvent,
  CursorPage,
  WorkQueueFilter,
  BulkAcceptPreview,
  BulkAcceptResult,
  AreaWorkloadSummary,
  ComplaintStatus,
  PriorityBand,
} from '../types';
import type { ICaseOperationsService } from './ICaseOperationsService';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

interface StoredCase extends IncidentCaseSummary {
  reports: CaseReportRow[];
  activity: CaseActivityEvent[];
}

export type HeadOverviewPeriod = 'today' | 'yesterday' | 'month' | 'year';
export type ComplaintsDateFilter = 'all' | 'today' | 'yesterday' | 'month';

export interface HeadPeriodOverview {
  period: HeadOverviewPeriod;
  totalActive: number;
  newComplaints: number;
  underReview: number;
  inProgress: number;
  awaitingVerification: number;
}

export interface HeadIndependentComplaintRow {
  id: string;
  referenceNumber: string;
  heading: string;
  sanitizedText: string;
  factualSummary: string;
  locality: string;
  publicPlace: string;
  district: string;
  issueTypes: string[];
  status: ComplaintStatus;
  workOrderStatus?: 'assigned' | 'in_progress' | 'pending_review' | 'verified' | 'returned' | null;
  workOrderId?: string | null;
  assignedOfficerId?: string | null;
  assignedOfficerName?: string | null;
  submittedAt: string;
  updatedAt: string;
  priority: PriorityBand;
  latitude?: number | null;
  longitude?: number | null;
  rawText?: string;
  photoUrl?: string | null;
}

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

export function getPktPeriodBounds(period: HeadOverviewPeriod | ComplaintsDateFilter, nowMs = Date.now()): { startMs: number; endMs: number } {
  if (period === 'all') {
    return { startMs: 0, endMs: Number.MAX_SAFE_INTEGER };
  }
  // Asia/Karachi is fixed UTC+05:00 (no DST)
  const pktNow = new Date(nowMs + PKT_OFFSET_MS);
  const y = pktNow.getUTCFullYear();
  const m = pktNow.getUTCMonth();
  const d = pktNow.getUTCDate();

  const todayStartUtc = Date.UTC(y, m, d, 0, 0, 0, 0) - PKT_OFFSET_MS;
  if (period === 'today') {
    return { startMs: todayStartUtc, endMs: nowMs };
  }
  if (period === 'yesterday') {
    return { startMs: todayStartUtc - 86400000, endMs: todayStartUtc - 1 };
  }
  if (period === 'month') {
    return { startMs: Date.UTC(y, m, 1, 0, 0, 0, 0) - PKT_OFFSET_MS, endMs: nowMs };
  }
  return { startMs: Date.UTC(y, 0, 1, 0, 0, 0, 0) - PKT_OFFSET_MS, endMs: nowMs };
}

export class CaseOperationsService implements ICaseOperationsService {
  private casesByDept: Map<DepartmentId, StoredCase[]> = new Map();
  private batchOperations: Map<string, BulkAcceptResult> = new Map();
  private liveUserId: string | null = null;

  private demoAllowed(): boolean {
    return !isSupabaseConfigured() && (import.meta.env.DEV || import.meta.env.MODE === 'test');
  }

  constructor() {
    this.casesByDept.clear();
    if (this.demoAllowed()) this.seedAllDepartments();
  }

  public resetToDefault(): void {
    this.batchOperations.clear();
    this.casesByDept.clear();
    if (this.demoAllowed()) this.seedAllDepartments();
  }

  public isDemonstrationWorkspace(): boolean {
    return this.demoAllowed();
  }

  private seedAllDepartments() {
    const departments: DepartmentId[] = [
      'kmc',
      'kwsc',
      'kelectric',
      'ssgc',
      'sbca',
      'sswmb',
    ];

    for (const dept of departments) {
      this.casesByDept.set(dept, this.generateDepartmentSeed(dept));
    }
  }

  private generateDepartmentSeed(dept: DepartmentId): StoredCase[] {
    const landmarks = [
      'University Road near NED University',
      'Maskan Chowrangi bus stop',
      'Sector 35 public service road',
      'Water Pump Chowrangi near market',
      'Block H commercial market road',
      'Block 6 service lane near park',
      'Hasan Square main crossing',
      'School Road near Sector 5',
      'Preedy Street crossing',
      'Block 4 main footpath',
      'Block 12 storm drain crossing',
      'Block J playground entrance',
      'Tariq Road commercial strip',
      'Boat Basin food street',
      'Nagan Chowrangi underpass',
      'Five Star Chowrangi service road',
      'Dawood Chowrangi main junction',
      'Sindhi Muslim Society roundabout',
      'Bilawal Chowrangi coastline road',
      'Shaheed-e-Millat expressway bridge',
      'Burns Road heritage street',
      'Rashid Minhas Road flyover',
      'Allama Iqbal Road junction',
      'Shahrah-e-Faisal service lane',
    ];
    const segments = landmarks;

    const areas = [
      'Gulshan-e-Iqbal',
      'Korangi',
      'Gulberg',
      'North Nazimabad',
      'Saddar',
      'Clifton',
      'PECHS',
    ];

    // Department-specific configurations
    const configMap: Record<
      Exclude<DepartmentId, 'unassigned'>,
      {
        family: string;
        issues: string[];
        titleGen: (issue: string, place: string) => string;
        narrativeGen: (issue: string, place: string) => string;
        leadPothole: { title: string; issue: string; summary: string };
        urgentSolo: { title: string; issue: string; summary: string };
      }
    > = {
      kmc: {
        family: 'Roads & Infrastructure',
        issues: [
          'Road damage',
          'Road safety',
          'Road drainage',
          'Road obstruction',
          'Footpath obstruction',
        ],
        titleGen: (issue, place) =>
          issue === 'Road damage'
            ? `Road surface damaged — ${place}`
            : issue === 'Road safety'
            ? `Road collapse hazard — ${place}`
            : issue === 'Road drainage'
            ? `Damaged road drain — ${place}`
            : `Obstruction on street — ${place}`,
        narrativeGen: (_issue, place) =>
          `University Road par road bohot toot gayi hai, ${place} ke qareeb gadiyan mushkil se guzarti hain. Is jagah repair ki zaroorat hai.`,
        leadPothole: {
          title: 'Road surface damaged near NED University',
          issue: 'Road damage',
          summary:
            'Road surface damage and deep potholes reported near the University Road crossing at NED University. Several motorists report acute difficulty passing this section; staff must verify on ground and dispatch road repair.',
        },
        urgentSolo: {
          title: 'Road collapsed beside bus stop',
          issue: 'Road safety',
          summary:
            'A resident reports an acute road collapse beside the public bus stop at Maskan Chowrangi. Immediate structural safety inspection is needed.',
        },
      },
      kwsc: {
        family: 'Water & Sewerage',
        issues: [
          'Pipeline burst',
          'Sewage overflow',
          'Water shortage',
          'Contaminated water',
          'Open sewer manhole',
        ],
        titleGen: (issue, place) =>
          issue === 'Pipeline burst'
            ? `Broken drinking water pipe — ${place}`
            : issue === 'Sewage overflow'
            ? `Sewage overflow on street — ${place}`
            : issue === 'Contaminated water'
            ? `Contaminated water supply — ${place}`
            : `Water supply disruption — ${place}`,
        narrativeGen: (_issue, place) =>
          `Drinking water pipeline burst ho gaya hai ${place} ke paas, saaf pani zaya ho raha hai aur gali mein keecharr hai.`,
        leadPothole: {
          title: 'Broken drinking water pipe near NED University',
          issue: 'Pipeline burst',
          summary:
            'Major drinking water distribution line burst near University Road. Potable water is flooding the roadway while residential blocks face supply loss.',
        },
        urgentSolo: {
          title: 'Sewage overflow entering clinical premises',
          issue: 'Sewage overflow',
          summary:
            'Raw sewage overflowing from main line directly into hospital access lane. Immediate vacuum tanker and line clearance required.',
        },
      },
      kelectric: {
        family: 'Electricity & Grid',
        issues: [
          'Sparking wire hazard',
          'Transformer blast',
          'Unscheduled outage',
          'Loose high-voltage cable',
          'Broken streetlight',
        ],
        titleGen: (issue, place) =>
          issue === 'Sparking wire hazard'
            ? `Dangerous sparking wire — ${place}`
            : issue === 'Transformer blast'
            ? `Damaged PMT transformer — ${place}`
            : `Power outage — ${place}`,
        narrativeGen: (_issue, place) =>
          `Khula taar zameen par gira hua hai ${place} ke samnay, chingariyan nikal rahi hain, bohot khatra hai.`,
        leadPothole: {
          title: 'Dangerous sparking wire near University Road',
          issue: 'Sparking wire hazard',
          summary:
            'Overhead distribution line snapped and hanging near pedestrian walkway. Sparks reported when energized; grid protection dispatch required.',
        },
        urgentSolo: {
          title: 'Live conductor cable on wet street',
          issue: 'Loose high-voltage cable',
          summary:
            'Exposed live electrical conductor resting on waterlogged pavement near school crossing. Urgent de-energization and crew dispatch needed.',
        },
      },
      ssgc: {
        family: 'Gas Distribution',
        issues: [
          'Gas leak emergency',
          'Low pressure',
          'Gas line damage',
          'Unmetered line leak',
          'Pipeline corrosion',
        ],
        titleGen: (issue, place) =>
          issue === 'Gas leak emergency'
            ? `Underground gas leak — ${place}`
            : `Severe gas low pressure — ${place}`,
        narrativeGen: (_issue, place) =>
          `Sui gas pipeline se gas leak ho rahi hai ${place} ke qareeb, shadeed smell hai aur blast ka dar hai.`,
        leadPothole: {
          title: 'Sustained gas leak near market crossing',
          issue: 'Gas leak emergency',
          summary:
            'Underground gas distribution pipeline leaking near market entrance. Distinct odor reported; emergency valve shutdown and sniffer verification required.',
        },
        urgentSolo: {
          title: 'Ruptured gas main beside residential complex',
          issue: 'Gas leak emergency',
          summary:
            'Excavation puncture on main gas feeder pipe with loud hissing sound. Evacuation cordon and rapid repair required.',
        },
      },
      sbca: {
        family: 'Building Control',
        issues: [
          'Structural cracks',
          'Illegal multi-story addition',
          'Balcony collapse risk',
          'Hazardous excavation',
          'Encroached exit',
        ],
        titleGen: (issue, place) =>
          issue === 'Structural cracks'
            ? `Dangerous structural cracks — ${place}`
            : `Unauthorized construction — ${place}`,
        narrativeGen: (_issue, place) =>
          `Imarat ki deewar mein baray cracks aa gaye hain ${place} par, girnay ka khatra hai.`,
        leadPothole: {
          title: 'Structural cracks on commercial plaza facade',
          issue: 'Structural cracks',
          summary:
            'Load-bearing pillar exhibiting severe shear cracks after unauthorized basement alterations. Immediate engineering inspection requested.',
        },
        urgentSolo: {
          title: 'Imminent balcony collapse over footpath',
          issue: 'Balcony collapse risk',
          summary:
            'Second floor cantilever balcony sagging visibly with spalling concrete falling onto pedestrian walkway below.',
        },
      },
      sswmb: {
        family: 'Solid Waste Management',
        issues: [
          'Garbage uncollected',
          'Overflowing public dumpster',
          'Illegal dumping on road',
          'Stagnant waste accumulation',
          'Drain clogged by refuse',
        ],
        titleGen: (issue, place) =>
          issue === 'Overflowing public dumpster'
            ? `Overflowing dumpster — ${place}`
            : `Uncollected garbage accumulation — ${place}`,
        narrativeGen: (_issue, place) =>
          `Kachra pichlay chaar din se nahi uthaya gaya ${place} par, shadeed badbu hai aur machhar phail rahay hain.`,
        leadPothole: {
          title: 'Overflowing public dumpster near University Road',
          issue: 'Overflowing public dumpster',
          summary:
            'Municipal garbage dumpster overflowing onto main roadway for over five days. Refuse is blocking lane access and posing acute sanitary nuisance.',
        },
        urgentSolo: {
          title: 'Toxic hospital waste dumped in residential lane',
          issue: 'Illegal dumping on road',
          summary:
            'Clinical and biohazard waste discarded adjacent to residential open plot. Immediate hazardous disposal dispatch required.',
        },
      },
    };

    const cfg = (dept in configMap ? configMap[dept as keyof typeof configMap] : configMap.kmc);
    const result: StoredCase[] = [];

    // Case 1: Flagship 50-in-1 scenario (48 awaiting acceptance, 2 resolved)
    const leadReports: CaseReportRow[] = Array.from({ length: 50 }, (_, r) => {
      const isResolved = r >= 48;
      const status: ComplaintStatus = isResolved ? 'resolved' : 'assigned';
      const submitted = new Date(
        Date.UTC(2026, 10, 15 - 6, 9, 48 + (r % 10))
      ).toISOString();
      return {
        complaintId: `khi-comp-${dept}-0050${String(r).padStart(4, '0')}`,
        referenceNumber: `KHI-2026-${String(500000 + r).padStart(8, '0')}`,
        submittedAt: submitted,
        updatedAt: submitted,
        status,
        sanitizedNarrativePreview:
          r === 0
            ? cfg.narrativeGen(cfg.leadPothole.issue, segments[0])
            : r % 3 === 0
            ? `University Road par road bohot toot gayi hai, gadiyan mushkil se guzarti hain.`
            : r % 3 === 1
            ? `NED University ke pass gehra gadda hai, rasta band hota hai.`
            : `Main road ke qareeb asphalt toot gaya hai, road repair karain.`,
        publicLocation: segments[0],
        linkState: 'linked',
        linkMethod: r === 0 ? 'auto_asset' : 'auto_cluster',
        uniquePersonId: `resident-${dept}-${r % 42}`,
      };
    });

    const leadActivity: CaseActivityEvent[] = [
      {
        id: `act-${dept}-001`,
        caseId: `C-2051`,
        eventType: 'created',
        label: 'Case created',
        detail: `First sanitized citizen report linked to case C-2051.`,
        actorLabel: 'System Classifier',
        createdAt: new Date(Date.UTC(2026, 10, 9, 9, 48)).toISOString(),
        formattedWhen: '9 Nov 2026 · 2:48 PM PKT',
      },
      {
        id: `act-${dept}-002`,
        caseId: `C-2051`,
        eventType: 'linked',
        label: '50 reports linked',
        detail: `50 corroborating citizen reports associated with public asset: University Road near NED University.`,
        actorLabel: 'Incident Matching Engine',
        createdAt: new Date(Date.UTC(2026, 10, 15, 6, 10)).toISOString(),
        formattedWhen: '15 Nov 2026 · 11:10 AM PKT',
      },
    ];

    result.push({
      id: `C-2051`,
      caseNumber: `C-2051`,
      departmentId: dept,
      title: cfg.leadPothole.title,
      issueFamily: cfg.family,
      issueSubtype: cfg.leadPothole.issue,
      publicPlace: segments[0],
      district: 'District East',
      locality: 'Gulshan-e-Iqbal',
      workStatus: 'needs_acceptance',
      linkedReportCount: 50,
      uniqueReporterCount: 42,
      pendingAcceptanceCount: 48,
      priority: 'normal',
      priorityReason:
        'Standard municipal priority. High report volume informs operational scale but routine defects do not automatically escalate to life safety.',
      firstReportedAt: new Date(Date.UTC(2026, 10, 9, 9, 48)).toISOString(),
      lastReportedAt: new Date(Date.UTC(2026, 10, 15, 6, 10)).toISOString(),
      oldestPendingAt: new Date(Date.UTC(2026, 10, 9, 9, 48)).toISOString(),
      ageDays: 6,
      assignedStaffId: null,
      assignedStaffLabel: 'Unassigned',
      summary: cfg.leadPothole.summary,
      version: 1,
      reports: leadReports,
      activity: leadActivity,
    });

    // Case 2: Solo Severe Hazard (Priority outranking volume)
    const urgentSoloReport: CaseReportRow = {
      complaintId: `khi-comp-${dept}-00480001`,
      referenceNumber: `KHI-2026-00480001`,
      submittedAt: new Date(Date.UTC(2026, 10, 14, 9, 15)).toISOString(),
      updatedAt: new Date(Date.UTC(2026, 10, 14, 9, 15)).toISOString(),
      status: 'assigned',
      sanitizedNarrativePreview: cfg.narrativeGen(
        cfg.urgentSolo.issue,
        segments[1]
      ),
      publicLocation: segments[1],
      linkState: 'linked',
      linkMethod: 'auto_asset',
      uniquePersonId: `resident-${dept}-solo`,
    };

    result.push({
      id: `C-2048`,
      caseNumber: `C-2048`,
      departmentId: dept,
      title: cfg.urgentSolo.title,
      issueFamily: cfg.family,
      issueSubtype: cfg.urgentSolo.issue,
      publicPlace: segments[1],
      district: 'District East',
      locality: 'Gulshan-e-Iqbal',
      workStatus: 'needs_acceptance',
      linkedReportCount: 1,
      uniqueReporterCount: 1,
      pendingAcceptanceCount: 1,
      priority: 'critical',
      priorityReason:
        'Life Safety: Acute physical collapse hazard threatening public transit passengers and pedestrians.',
      firstReportedAt: new Date(Date.UTC(2026, 10, 14, 9, 15)).toISOString(),
      lastReportedAt: new Date(Date.UTC(2026, 10, 14, 9, 15)).toISOString(),
      oldestPendingAt: new Date(Date.UTC(2026, 10, 14, 9, 15)).toISOString(),
      ageDays: 1,
      assignedStaffId: null,
      assignedStaffLabel: 'Unassigned',
      summary: cfg.urgentSolo.summary,
      version: 1,
      reports: [urgentSoloReport],
      activity: [
        {
          id: `act-${dept}-003`,
          caseId: 'C-2048',
          eventType: 'created',
          label: 'Critical Hazard Logged',
          detail: 'Single report escalated immediately to Priority queue due to acute physical collapse risk.',
          actorLabel: 'Safety Rules Engine',
          createdAt: new Date(Date.UTC(2026, 10, 14, 9, 15)).toISOString(),
          formattedWhen: '14 Nov 2026 · 2:15 PM PKT',
        },
      ],
    });

    // Case 3: Secondary Critical Case
    const manholeReports: CaseReportRow[] = Array.from({ length: 4 }, (_, r) => ({
      complaintId: `khi-comp-${dept}-0001000${r}`,
      referenceNumber: `KHI-2026-0001000${r}`,
      submittedAt: new Date(Date.UTC(2026, 10, 12, 10, 10 + r * 5)).toISOString(),
      updatedAt: new Date(Date.UTC(2026, 10, 12, 10, 10 + r * 5)).toISOString(),
      status: 'assigned',
      sanitizedNarrativePreview: 'Khula gutter playground ke gate ke paas hai, bachay khel rahay hain, hadsay ka dar hai.',
      publicLocation: segments[11],
      linkState: 'linked',
      linkMethod: 'auto_cluster',
      uniquePersonId: `resident-${dept}-manhole-${r}`,
    }));

    result.push({
      id: `C-2001`,
      caseNumber: `C-2001`,
      departmentId: dept,
      title: 'Open manhole beside playground',
      issueFamily: cfg.family,
      issueSubtype: 'Road safety',
      publicPlace: segments[11],
      district: 'District Central',
      locality: 'North Nazimabad',
      workStatus: 'needs_acceptance',
      linkedReportCount: 4,
      uniqueReporterCount: 4,
      pendingAcceptanceCount: 4,
      priority: 'critical',
      priorityReason:
        'Life Safety: Uncovered deep manhole at child recreational area requires urgent physical barrier and slab replacement.',
      firstReportedAt: new Date(Date.UTC(2026, 10, 12, 10, 10)).toISOString(),
      lastReportedAt: new Date(Date.UTC(2026, 10, 12, 10, 25)).toISOString(),
      oldestPendingAt: new Date(Date.UTC(2026, 10, 12, 10, 10)).toISOString(),
      ageDays: 3,
      assignedStaffId: null,
      assignedStaffLabel: 'Unassigned',
      summary:
        'Four independent reports describe an uncovered public manhole right beside the park entrance. Immediate emergency cover replacement needed.',
      version: 1,
      reports: manholeReports,
      activity: [
        {
          id: `act-${dept}-004`,
          caseId: 'C-2001',
          eventType: 'created',
          label: 'Case Created',
          detail: 'Emergency case opened for open manhole.',
          actorLabel: 'Intake Service',
          createdAt: new Date(Date.UTC(2026, 10, 12, 10, 10)).toISOString(),
          formattedWhen: '12 Nov 2026 · 3:10 PM PKT',
        },
      ],
    });

    // 9 More Core Seed Cases matching Prototype
    const otherSeeds = [
      {
        id: 'C-2044',
        title: 'Road drainage damaged near Sector 35',
        issue: 'Road drainage',
        area: 'Korangi',
        place: 'Sector 35 public service road',
        vol: 18,
        status: 'assigned' as ComplaintStatus,
        risk: 'high' as PriorityBand,
        age: 5,
        summary:
          'Reports describe severe drainage-related road damage in Sector 35. Road foundation is weakening due to persistent waterlogging.',
      },
      {
        id: 'C-2038',
        title: 'Road surface sinking beside market',
        issue: 'Road damage',
        area: 'Gulberg',
        place: 'Water Pump Chowrangi',
        vol: 27,
        status: 'in_progress' as ComplaintStatus,
        risk: 'high' as PriorityBand,
        age: 8,
        summary:
          'Multiple residents report a sinking road surface near the market square. Field inspection team dispatched.',
      },
      {
        id: 'C-2036',
        title: 'Debris blocking market access road',
        issue: 'Road obstruction',
        area: 'North Nazimabad',
        place: 'Block H market road',
        vol: 14,
        status: 'assigned' as ComplaintStatus,
        risk: 'normal' as PriorityBand,
        age: 3,
        summary:
          'Residents report substantial construction debris obstructing the public market access street.',
      },
      {
        id: 'C-2032',
        title: 'Large pothole in service lane',
        issue: 'Road damage',
        area: 'PECHS',
        place: 'Block 6 service lane near park',
        vol: 3,
        status: 'accepted' as ComplaintStatus,
        risk: 'high' as PriorityBand,
        age: 2,
        summary:
          'Three reports describe a deep pothole in the public service lane.',
      },
      {
        id: 'C-2028',
        title: 'Uneven road at main crossing',
        issue: 'Road damage',
        area: 'Gulshan-e-Iqbal',
        place: 'Hasan Square crossing',
        vol: 32,
        status: 'assigned' as ComplaintStatus,
        risk: 'normal' as PriorityBand,
        age: 4,
        summary:
          'Multiple reports describe uneven road surface causing vehicular congestion at the crossing.',
      },
      {
        id: 'C-2020',
        title: 'Flood-damaged road beside public school',
        issue: 'Road damage',
        area: 'Korangi',
        place: 'School Road near sector 5',
        vol: 12,
        status: 'in_progress' as ComplaintStatus,
        risk: 'high' as PriorityBand,
        age: 7,
        summary:
          'Road damage reported beside school entrance following rain. Field crew scheduled for resurfacing.',
      },
      {
        id: 'C-2017',
        title: 'Damaged traffic lane near public crossing',
        issue: 'Road damage',
        area: 'Saddar',
        place: 'Preedy Street crossing',
        vol: 8,
        status: 'assigned' as ComplaintStatus,
        risk: 'normal' as PriorityBand,
        age: 4,
        summary:
          'Several drivers report pothole damage in the traffic lane near Preedy Street.',
      },
      {
        id: 'C-2011',
        title: 'Construction debris blocking footpath',
        issue: 'Footpath obstruction',
        area: 'Clifton',
        place: 'Block 4 main footpath',
        vol: 6,
        status: 'accepted' as ComplaintStatus,
        risk: 'normal' as PriorityBand,
        age: 5,
        summary:
          'Pedestrians report commercial building debris obstructing the sidewalk.',
      },
      {
        id: 'C-2005',
        title: 'Damaged road drain after heavy rain',
        issue: 'Road drainage',
        area: 'Gulberg',
        place: 'Block 12 service road drain',
        vol: 19,
        status: 'resolved' as ComplaintStatus,
        risk: 'normal' as PriorityBand,
        age: 4,
        summary:
          'Road drain near Block 12 was damaged and repaired. Field completion verified on ground.',
      },
    ];

    for (const seed of otherSeeds) {
      const caseReports: CaseReportRow[] = Array.from(
        { length: seed.vol },
        (_, r) => {
          const submitted = new Date(
            Date.UTC(2026, 10, 15 - seed.age, 10, r * 4)
          ).toISOString();
          return {
            complaintId: `khi-comp-${dept}-${seed.id}-${r}`,
            referenceNumber: `KHI-2026-${seed.id.replace('C-', '')}${String(
              r
            ).padStart(4, '0')}`,
            submittedAt: submitted,
            updatedAt: submitted,
            status: seed.status,
            sanitizedNarrativePreview: `${seed.issue} ka issue ${seed.place} par hai, barah-e-karam hal karein.`,
            publicLocation: seed.place,
            linkState: 'linked',
            linkMethod: 'auto_cluster',
            uniquePersonId: `resident-${dept}-${seed.id}-${r % 11}`,
          };
        }
      );

      const pendingCount =
        seed.status === 'assigned'
          ? seed.vol
          : seed.status === 'accepted' || seed.status === 'in_progress'
          ? 0
          : 0;

      result.push({
        id: seed.id,
        caseNumber: seed.id,
        departmentId: dept,
        title: seed.title,
        issueFamily: cfg.family,
        issueSubtype: seed.issue,
        publicPlace: seed.place,
        district:
          seed.area === 'Gulshan-e-Iqbal'
            ? 'District East'
            : seed.area === 'Gulberg' || seed.area === 'North Nazimabad'
            ? 'District Central'
            : seed.area === 'Korangi'
            ? 'District Korangi'
            : 'District South',
        locality: seed.area,
        workStatus:
          seed.status === 'assigned'
            ? 'needs_acceptance'
            : seed.status === 'accepted'
            ? 'accepted'
            : seed.status === 'in_progress'
            ? 'in_progress'
            : 'completed',
        linkedReportCount: seed.vol,
        uniqueReporterCount: Math.min(
          seed.vol,
          new Set(caseReports.map((r) => r.uniquePersonId)).size
        ),
        pendingAcceptanceCount: pendingCount,
        priority: seed.risk,
        priorityReason:
          seed.risk === 'high'
            ? 'Sustained service disruption and multi-day citizen wait.'
            : 'Routine municipal grievance.',
        firstReportedAt: new Date(
          Date.UTC(2026, 10, 15 - seed.age, 10, 0)
        ).toISOString(),
        lastReportedAt: new Date(
          Date.UTC(2026, 10, 15 - seed.age, 10, seed.vol * 4)
        ).toISOString(),
        oldestPendingAt:
          pendingCount > 0
            ? new Date(
                Date.UTC(2026, 10, 15 - seed.age, 10, 0)
              ).toISOString()
            : null,
        ageDays: seed.age,
        assignedStaffId: null,
        assignedStaffLabel:
          seed.id === 'C-2038'
            ? 'Road works team'
            : seed.id === 'C-2020'
            ? 'Field crew B'
            : 'Unassigned',
        summary: seed.summary,
        version: 1,
        reports: caseReports,
        activity: [
          {
            id: `act-${dept}-${seed.id}-01`,
            caseId: seed.id,
            eventType: 'created',
            label: 'Case opened',
            detail: `Case created with ${seed.vol} linked reports.`,
            actorLabel: 'Citizen Intake',
            createdAt: new Date(Date.UTC(2026, 10, Math.max(1, 15 - seed.age), 10, 0)).toISOString(),
            formattedWhen: `${Math.max(1, 15 - seed.age)} Nov 2026 · 10:00 AM PKT`,
          },
        ],
      });
    }

    // Generate 92 more distinct cases across genuine landmarks to reach 104 total cases & 1,252 reports
    for (let n = 0; n < 92; n++) {
      const area = areas[n % areas.length];
      const place = segments[n % segments.length];
      const issue = cfg.issues[n % cfg.issues.length];
      const volume = 1 + ((n * 7) % 22);
      const age = 1 + (n % 15);
      const status: ComplaintStatus =
        n % 8 === 0 ? 'resolved' : n % 9 === 0 ? 'in_progress' : 'assigned';
      const id = `C-${1700 - n}`;
      const title = cfg.titleGen(issue, place);
      const risk: PriorityBand = age > 11 ? 'high' : 'normal';

      const syntheticReports: CaseReportRow[] = Array.from(
        { length: volume },
        (_, r) => {
          const submitted = new Date(
            Date.UTC(2026, 10, 15 - age, 10, r % 60)
          ).toISOString();
          return {
            complaintId: `khi-comp-${dept}-${id}-${r}`,
            referenceNumber: `KHI-2026-${String(650000 + n * 30 + r).padStart(
              8,
              '0'
            )}`,
            submittedAt: submitted,
            updatedAt: submitted,
            status,
            sanitizedNarrativePreview: `${issue} ka issue ${place} ke qareeb hai, action karein.`,
            publicLocation: place,
            linkState: 'linked',
            linkMethod: 'auto_cluster',
            uniquePersonId: `synthetic-${dept}-${n}-${r}`,
          };
        }
      );

      const pendingCount = status === 'assigned' ? volume : 0;

      result.push({
        id,
        caseNumber: id,
        departmentId: dept,
        title,
        issueFamily: cfg.family,
        issueSubtype: issue,
        publicPlace: place,
        district:
          area === 'Gulshan-e-Iqbal'
            ? 'District East'
            : area === 'Gulberg' || area === 'North Nazimabad'
            ? 'District Central'
            : area === 'Korangi'
            ? 'District Korangi'
            : 'District South',
        locality: area,
        workStatus:
          status === 'assigned'
            ? 'needs_acceptance'
            : status === 'in_progress'
            ? 'in_progress'
            : 'completed',
        linkedReportCount: volume,
        uniqueReporterCount: Math.min(
          volume,
          new Set(syntheticReports.map((r) => r.uniquePersonId)).size
        ),
        pendingAcceptanceCount: pendingCount,
        priority: risk,
        priorityReason:
          risk === 'high'
            ? 'Oldest unaddressed public report exceeds 10 days.'
            : 'Standard municipal backlog.',
        firstReportedAt: new Date(
          Date.UTC(2026, 10, 15 - age, 10, 0)
        ).toISOString(),
        lastReportedAt: new Date(
          Date.UTC(2026, 10, 15 - age, 10, volume % 60)
        ).toISOString(),
        oldestPendingAt:
          pendingCount > 0
            ? new Date(Date.UTC(2026, 10, 15 - age, 10, 0)).toISOString()
            : null,
        ageDays: age,
        assignedStaffId: null,
        assignedStaffLabel: 'Unassigned',
        summary: `People have reported ${issue.toLowerCase()} near ${place}, ${area}.`,
        version: 1,
        reports: syntheticReports,
        activity: [
          {
            id: `act-${dept}-${id}-01`,
            caseId: id,
            eventType: 'created',
            label: 'Case opened',
            detail: 'Case opened from citizen report.',
            actorLabel: 'Citizen Intake',
            createdAt: new Date(Date.UTC(2026, 10, Math.max(1, 15 - age), 9, 0)).toISOString(),
            formattedWhen: `${Math.max(1, 15 - age)} Nov 2026 · 9:00 AM PKT`,
          },
        ],
      });
    }

    return result;
  }

  // Never mix fixture cases, inferred clusters, or a previous user's records
  // with the current RLS-scoped operational snapshot.
  private async requireLiveIdentity(): Promise<string> {
    if (!supabase || !isSupabaseConfigured()) throw new Error('Live service unavailable.');
    const {data, error} = await supabase.auth.getUser();
    if (error || !data.user) {
      this.casesByDept.clear();
      this.batchOperations.clear();
      this.liveUserId = null;
      throw new Error('An authenticated staff session is required.');
    }
    if (this.liveUserId !== data.user.id) {
      this.casesByDept.clear();
      this.batchOperations.clear();
      this.liveUserId = data.user.id;
    }
    return data.user.id;
  }

  private async syncWithSupabase(deptId: DepartmentId): Promise<void> {
    if (this.demoAllowed()) return;
    this.casesByDept.delete(deptId);
    if (!supabase || !isSupabaseConfigured()) return;
    const actor = await this.requireLiveIdentity();
    const allowed = ['kmc','kwsc','kelectric','ssgc','sswmb','sbca'];
    if (!allowed.includes(deptId)) throw new Error('Invalid department scope.');
    const [complaintResult, orderResult, linkResult] = await Promise.all([
      supabase.from('complaints')
        .select('id,reference_number,assigned_department_id,assigned_department_ids,generated_heading,title,sanitized_description,factual_summary,incident_public_location,incident_locality,incident_district,status,manual_priority,manual_priority_reason,created_at,updated_at')
        .or(`assigned_department_id.eq.${deptId},assigned_department_ids.cs.{${deptId}}`)
        .eq('is_demonstration', false).order('created_at', {ascending:false}),
      supabase.from('department_work_orders').select('id,anchor_complaint_id,officer_id,status').eq('department_id',deptId),
      supabase.from('department_work_order_reports').select('order_id,complaint_id').eq('department_id',deptId),
    ]);
    if (complaintResult.error || orderResult.error || linkResult.error) {
      throw new Error('Live work queue could not be loaded. No cached or demonstration records were substituted.');
    }
    if ((await this.requireLiveIdentity()) !== actor) throw new Error('Staff session changed. Reload the work queue.');
    const orders = new Map((orderResult.data || []).map(row => [row.id,row]));
    const linked = new Map((linkResult.data || []).map(row => [row.complaint_id, row.order_id]));
    const rows: StoredCase[] = (complaintResult.data || []).map(row => {
      const order = orders.get(linked.get(row.id)) ?? (orderResult.data || []).find(o => o.anchor_complaint_id === row.id);
      const pending = row.status === 'assigned' && row.assigned_department_id === deptId && !order;
      const finished = row.status === 'resolved' || row.status === 'rejected' || order?.status === 'verified';
      const workStatus = finished ? 'completed' : order?.status === 'in_progress' || order?.status === 'pending_review' || row.status === 'in_progress' ? 'in_progress' : row.status === 'accepted' || order?.status === 'assigned' ? 'accepted' : row.status === 'under_review' || order?.status === 'returned' ? 'on_hold' : 'needs_acceptance';
      const priority = (['critical','high','normal','low'].includes(row.manual_priority) ? row.manual_priority : 'normal') as PriorityBand;
      const report: CaseReportRow = {
        complaintId: row.id, referenceNumber: row.reference_number, status: row.status,
        submittedAt: row.created_at, updatedAt: row.updated_at,
        sanitizedNarrativePreview: row.sanitized_description || '',
        publicLocation: row.incident_public_location || null, linkState: order ? 'linked' : 'suggested',
      };
      return {
        id: row.id, caseNumber: row.reference_number, departmentId: deptId,
        title: row.generated_heading || row.title || 'Citizen complaint',
        issueFamily: 'Municipal complaint', issueSubtype: deptId,
        publicPlace: row.incident_public_location || '', district: row.incident_district || '', locality: row.incident_locality || '',
        workStatus, linkedReportCount: 1, uniqueReporterCount: 1, pendingAcceptanceCount: pending ? 1 : 0,
        priority, priorityReason: row.manual_priority_reason || 'No recorded manual priority adjustment.',
        firstReportedAt: row.created_at, lastReportedAt: row.updated_at,
        oldestPendingAt: pending ? row.created_at : null,
        ageDays: Math.max(0,Math.floor((Date.now()-new Date(row.created_at).getTime())/86400000)),
        assignedStaffId: order?.officer_id || null, assignedStaffLabel: order?.officer_id ? 'Assigned officer' : 'Unassigned',
        summary: row.factual_summary || row.sanitized_description || '', version: 1,
        reports: [report], activity: [],
      };
    });
    this.casesByDept.set(deptId,rows);
  }

  private async refreshLiveCase(caseId: string): Promise<void> {
    if (this.demoAllowed()) return;
    if (!supabase || !isSupabaseConfigured()) { this.casesByDept.clear(); return; }
    await this.requireLiveIdentity();
    const department = [...this.casesByDept.entries()].find(([,rows]) => rows.some(r => r.id === caseId || r.caseNumber === caseId))?.[0];
    if (department) await this.syncWithSupabase(department);
  }

  // --- API IMPLEMENTATION ---

  async listDepartmentCases(
    deptId: DepartmentId,
    filter: WorkQueueFilter
  ): Promise<CursorPage<IncidentCaseSummary>> {
    await this.syncWithSupabase(deptId);
    const list = this.casesByDept.get(deptId) || [];
    const query = (filter.searchQuery || '').trim().toLowerCase();

    // 1. Filter
    let filtered = list.filter((c) => {
      // Saved views
      if (filter.savedView === 'needs' && c.pendingAcceptanceCount === 0)
        return false;
      if (
        filter.savedView === 'unassigned' &&
        (c.assignedStaffLabel !== 'Unassigned' ||
          c.workStatus === 'completed')
      )
        return false;
      if (
        filter.savedView === 'mine' &&
        !(this.demoAllowed() ? c.assignedStaffLabel.toLowerCase().includes('team') : c.assignedStaffId === this.liveUserId)
      )
        return false;

      // Area filter
      if (filter.area && filter.area !== 'All areas' && c.locality !== filter.area)
        return false;

      // Issue filter
      const issueFilter = filter.issueType || (filter as any).issueSubtype;
      if (
        issueFilter &&
        issueFilter !== 'All issues' &&
        c.issueSubtype !== issueFilter
      )
        return false;

      // Query search
      if (query) {
        const matchesCase =
          c.title.toLowerCase().includes(query) ||
          c.locality.toLowerCase().includes(query) ||
          c.publicPlace.toLowerCase().includes(query) ||
          c.caseNumber.toLowerCase().includes(query);
        const matchesRef = c.reports.some((r) =>
          r.referenceNumber.toLowerCase().includes(query)
        );
        if (!matchesCase && !matchesRef) return false;
      }

      return true;
    });

    // 2. Sort
    if (filter.sort === 'oldest') {
      filtered.sort((a, b) => b.ageDays - a.ageDays);
    } else if (filter.sort === 'most_reports') {
      filtered.sort((a, b) => b.linkedReportCount - a.linkedReportCount);
    } else if (filter.sort === 'recently_updated') {
      filtered.sort((a, b) => a.ageDays - b.ageDays);
    } else {
      // Attention first: Critical risk (4), High risk (3), Pending > 0 (2), Others (1)
      const rank = (c: StoredCase) =>
        c.priority === 'critical'
          ? 4
          : c.priority === 'high'
          ? 3
          : c.pendingAcceptanceCount > 0
          ? 2
          : 1;
      filtered.sort((a, b) => rank(b) - rank(a) || b.ageDays - a.ageDays);
    }

    const total = filtered.length;
    const page = Math.max(0, filter.page);
    const pageSize = filter.pageSize || 25;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = page * pageSize;
    const items = filtered.slice(start, start + pageSize);

    return {
      items,
      nextCursor: page + 1 < totalPages ? String(page + 1) : null,
      prevCursor: page > 0 ? String(page - 1) : null,
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  async listDepartmentReports(
    deptId: DepartmentId,
    filter: WorkQueueFilter
  ): Promise<
    CursorPage<
      CaseReportRow & { caseId: string; caseTitle: string; area: string }
    >
  > {
    const casePage = await this.listDepartmentCases(deptId, {
      ...filter,
      page: 0,
      pageSize: 1000,
    });

    const allReports = casePage.items.flatMap((c) => {
      const stored = (this.casesByDept.get(deptId) || []).find(
        (sc) => sc.id === c.id
      );
      if (!stored) return [];
      return stored.reports.map((r) => ({
        ...r,
        caseId: c.id,
        caseTitle: c.title,
        area: c.locality,
      }));
    });

    allReports.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

    const total = allReports.length;
    const page = Math.max(0, filter.page);
    const pageSize = filter.pageSize || 25;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = page * pageSize;
    const items = allReports.slice(start, start + pageSize);

    return {
      items,
      nextCursor: page + 1 < totalPages ? String(page + 1) : null,
      prevCursor: page > 0 ? String(page - 1) : null,
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  async getCaseDetail(caseId: string): Promise<IncidentCaseSummary | null> {
    await this.refreshLiveCase(caseId);
    for (const list of this.casesByDept.values()) {
      const found = list.find((c) => c.id === caseId || c.caseNumber === caseId);
      if (found) return found;
    }
    return null;
  }

  async listCaseReports(
    caseId: string,
    search = '',
    page = 0,
    pageSize = 10
  ): Promise<CursorPage<CaseReportRow>> {
    await this.refreshLiveCase(caseId);
    let found: StoredCase | undefined;
    for (const list of this.casesByDept.values()) {
      found = list.find((c) => c.id === caseId || c.caseNumber === caseId);
      if (found) break;
    }
    if (!found) {
      return {
        items: [],
        nextCursor: null,
        prevCursor: null,
        total: 0,
        page: 0,
        pageSize,
        totalPages: 1,
      };
    }

    const q = search.trim().toLowerCase();
    const filtered = found.reports.filter(
      (r) =>
        !q ||
        r.referenceNumber.toLowerCase().includes(q) ||
        r.sanitizedNarrativePreview.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q)
    );

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(0, page), totalPages - 1);
    const start = safePage * pageSize;
    const items = filtered.slice(start, start + pageSize);

    return {
      items,
      nextCursor: safePage + 1 < totalPages ? String(safePage + 1) : null,
      prevCursor: safePage > 0 ? String(safePage - 1) : null,
      total,
      page: safePage,
      pageSize,
      totalPages,
    };
  }

  async listCaseActivity(caseId: string): Promise<CaseActivityEvent[]> {
    await this.refreshLiveCase(caseId);
    for (const list of this.casesByDept.values()) {
      const found = list.find((c) => c.id === caseId || c.caseNumber === caseId);
      if (found) return [...found.activity].reverse();
    }
    return [];
  }

  async listAreaWorkload(deptId: DepartmentId): Promise<AreaWorkloadSummary[]> {
    await this.syncWithSupabase(deptId);
    const list = this.casesByDept.get(deptId) || [];
    const areas = [
      'Gulshan-e-Iqbal',
      'Korangi',
      'Gulberg',
      'North Nazimabad',
      'Saddar',
      'Clifton',
      'PECHS',
    ];

    return areas
      .map((area) => {
        const areaCases = list.filter((c) => c.locality === area);
        const activeCases = areaCases.filter(
          (c) => c.workStatus !== 'completed'
        );
        const reportsCount = areaCases.reduce(
          (sum, c) => sum + c.linkedReportCount,
          0
        );
        const urgentCount = areaCases.filter(
          (c) => c.priority === 'critical' && c.workStatus !== 'completed'
        ).length;
        const oldestWait = activeCases.length
          ? Math.max(...activeCases.map((c) => c.ageDays))
          : 0;

        const issueFreq = new Map<string, number>();
        areaCases.forEach((c) => {
          issueFreq.set(
            c.issueSubtype,
            (issueFreq.get(c.issueSubtype) || 0) + 1
          );
        });

        const topIssues = Array.from(issueFreq.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2)
          .map(([iss]) => iss);

        return {
          area,
          activeCasesCount: activeCases.length,
          linkedReportsCount: reportsCount,
          urgentCasesCount: urgentCount,
          oldestWaitDays: oldestWait,
          topIssues,
        };
      })
      .sort((a, b) => b.activeCasesCount - a.activeCasesCount);
  }

  async previewBulkAcceptance(caseId: string): Promise<BulkAcceptPreview> {
    await this.refreshLiveCase(caseId);
    let found: StoredCase | undefined;
    for (const list of this.casesByDept.values()) {
      found = list.find((c) => c.id === caseId || c.caseNumber === caseId);
      if (found) break;
    }

    if (!found) {
      throw new Error(`Incident case ${caseId} not found.`);
    }

    const eligible = this.demoAllowed() ? found.reports.filter(
      (r) => r.status === 'assigned' || r.status === 'submitted'
    ).length : found.pendingAcceptanceCount;

    const byExcludedStatus: Partial<Record<ComplaintStatus, number>> = {};
    found.reports.forEach((r) => {
      if (r.status !== 'assigned' && r.status !== 'submitted') {
        byExcludedStatus[r.status] = (byExcludedStatus[r.status] || 0) + 1;
      }
    });

    return {
      caseId: found.id,
      caseNumber: found.caseNumber,
      caseTitle: found.title,
      caseVersion: found.version,
      totalLinked: found.reports.length,
      eligible,
      byExcludedStatus,
      userCanAccept: eligible > 0,
      requiredConfirmationLabel: `Accept ${eligible} eligible reports`,
    };
  }

  async executeBulkAcceptance(
    caseId: string,
    idempotencyKey: string
  ): Promise<BulkAcceptResult> {
    if (!this.demoAllowed()) {
      if (!supabase || !isSupabaseConfigured()) throw new Error('Live service unavailable.');
      await this.refreshLiveCase(caseId);
      const found = [...this.casesByDept.values()].flat().find(c => c.id === caseId || c.caseNumber === caseId);
      if (!found || found.reports.length !== 1 || found.pendingAcceptanceCount !== 1) throw new Error('Only an eligible individually assigned complaint may be accepted.');
      const {data,error} = await supabase.rpc('staff_accept_department_report_batch', {p_department_id:found.departmentId,p_complaint_ids:[found.reports[0].complaintId],p_idempotency_key:idempotencyKey});
      if (error || !data?.success || data.acceptedCount !== 1) throw new Error(error?.message || 'Acceptance was not confirmed by the server.');
      await this.syncWithSupabase(found.departmentId);
      return {operationId:data.operationId,idempotentReplay:!!data.idempotentReplay,caseId:found.id,caseVersion:found.version,totalLinked:1,accepted:1,skippedIneligible:0,completedAt:data.executedAt};
    }
    const opKey = `${caseId}:${idempotencyKey}`;
    const cached = this.batchOperations.get(opKey);
    if (cached) {
      return { ...cached, idempotentReplay: true };
    }

    let found: StoredCase | undefined;
    for (const list of this.casesByDept.values()) {
      found = list.find((c) => c.id === caseId || c.caseNumber === caseId);
      if (found) break;
    }

    if (!found) {
      throw new Error(`Incident case ${caseId} not found.`);
    }

    let acceptedCount = 0;
    let skippedCount = 0;
    const unchangedRefs: string[] = [];

    // Mutate reports atomically
    found.reports.forEach((r) => {
      if (r.status === 'assigned' || r.status === 'submitted') {
        r.status = 'accepted';
        r.updatedAt = new Date().toISOString();
        acceptedCount++;
      } else {
        skippedCount++;
        unchangedRefs.push(r.referenceNumber);
      }
    });

    // Update parent case
    found.pendingAcceptanceCount = 0;
    found.workStatus = 'accepted';
    found.version += 1;

    // Append case activity event
    const nowPkt = new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Karachi',
      hour12: true,
    })
      .format(new Date())
      .replace(',', ' · ') + ' PKT';

    found.activity.push({
      id: `act-bulk-${Date.now()}`,
      caseId: found.id,
      eventType: 'accepted',
      label: `${acceptedCount} reports accepted`,
      detail: `Operator confirmed batch acknowledgement for ${acceptedCount} eligible reports (${skippedCount} unchanged). Individual citizen timelines updated.`,
      actorLabel: 'Department Staff',
      createdAt: new Date().toISOString(),
      formattedWhen: nowPkt,
    });

    const result: BulkAcceptResult = {
      operationId: `op-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      idempotentReplay: false,
      caseId: found.id,
      caseVersion: found.version,
      totalLinked: found.reports.length,
      accepted: acceptedCount,
      skippedIneligible: skippedCount,
      unchangedReferences: unchangedRefs,
      completedAt: new Date().toISOString(),
    };

    this.batchOperations.set(opKey, result);

    return result;
  }

  async getCaseById(caseId: string): Promise<IncidentCaseSummary | null> {
    return this.getCaseDetail(caseId);
  }

  async listCases(deptId: DepartmentId, filter: WorkQueueFilter): Promise<CursorPage<IncidentCaseSummary>> {
    return this.listDepartmentCases(deptId, filter);
  }

  async getCaseActivity(caseId: string): Promise<CaseActivityEvent[]> {
    return this.listCaseActivity(caseId);
  }

  async getDepartmentWorkSummary(deptId: DepartmentId): Promise<{
    departmentId: DepartmentId;
    totalCases: number;
    totalReports: number;
    casesNeedingResponse: number;
    casesAccepted: number;
    reportsAwaitingAck: number;
    casesInProgress: number;
    casesCompleted: number;
    casesUnassigned: number;
    urgentCases: number;
    awaitingAcceptance: number;
  }> {
    await this.syncWithSupabase(deptId);
    const list = this.casesByDept.get(deptId) || [];
    const active = list.filter((c) => c.workStatus !== 'completed');
    const totalReports = list.reduce((s, c) => s + c.linkedReportCount, 0);
    const awaitingAcceptance = active.reduce(
      (s, c) => s + c.pendingAcceptanceCount,
      0
    );
    const casesNeedingResponse = active.filter(
      (c) => c.workStatus === 'needs_acceptance'
    ).length;
    const casesAccepted = active.filter(
      (c) => c.workStatus === 'accepted'
    ).length;
    const casesInProgress = active.filter(
      (c) => c.workStatus === 'in_progress'
    ).length;
    const casesCompleted = list.filter(
      (c) => c.workStatus === 'completed'
    ).length;
    const casesUnassigned = active.filter(
      (c) => !c.assignedStaffId || c.assignedStaffLabel === 'Unassigned'
    ).length;
    const urgentCases = active.filter((c) => c.priority === 'critical').length;

    return {
      departmentId: deptId,
      totalCases: list.length,
      totalReports,
      casesNeedingResponse,
      casesAccepted,
      reportsAwaitingAck: awaitingAcceptance,
      casesInProgress,
      casesCompleted,
      casesUnassigned,
      urgentCases,
      awaitingAcceptance,
    };
  }

  /**
   * V16 4-metric overview for the Head of Department dashboard.
   */
  async getHeadPeriodOverview(
    deptId: DepartmentId,
    period: HeadOverviewPeriod = 'today',
    orders: Array<{ id: string; anchor_complaint_id: string; officer_id: string; status: string }> = [],
    orderLinksMap: Map<string, Array<{ complaint_id: string }>> = new Map()
  ): Promise<HeadPeriodOverview> {
    await this.syncWithSupabase(deptId);
    const list = this.casesByDept.get(deptId) || [];
    const { startMs, endMs } = getPktPeriodBounds(period);

    const orderStatusByComplaint = new Map<string, string>();
    for (const order of orders) {
      orderStatusByComplaint.set(order.anchor_complaint_id, order.status);
      const linked = orderLinksMap.get(order.id);
      if (linked) {
        for (const item of linked) {
          orderStatusByComplaint.set(item.complaint_id, order.status);
        }
      }
    }

    let newComplaints = 0;
    let underReview = 0;
    let inProgress = 0;
    let awaitingVerification = 0;

    const seenIds = new Set<string>();

    for (const item of list) {
      const report = item.reports[0];
      const complaintId = report?.complaintId || item.id;
      if (seenIds.has(complaintId)) continue;

      const status = report?.status || 'assigned';
      if (status === 'resolved' || status === 'rejected' || item.workStatus === 'completed') {
        continue;
      }

      const ts = new Date(item.firstReportedAt).getTime();
      if (!Number.isFinite(ts) || ts < startMs || ts > endMs) continue;
      seenIds.add(complaintId);

      const woStatus = orderStatusByComplaint.get(complaintId);
      if (woStatus === 'pending_review') {
        awaitingVerification += 1;
      } else if (
        status === 'in_progress' ||
        item.workStatus === 'in_progress' ||
        woStatus === 'assigned' ||
        woStatus === 'in_progress' ||
        woStatus === 'returned'
      ) {
        inProgress += 1;
      } else if (status === 'under_review' || status === 'accepted' || item.workStatus === 'accepted') {
        underReview += 1;
      } else {
        newComplaints += 1;
      }
    }

    return {
      period,
      totalActive: newComplaints + underReview + inProgress + awaitingVerification,
      newComplaints,
      underReview,
      inProgress,
      awaitingVerification,
    };
  }

  /**
   * V16 flat independent incoming & active complaint rows for Head triage and detail reading.
   */
  async listIndependentComplaintsForHead(
    deptId: DepartmentId,
    options: {
      period?: ComplaintsDateFilter;
      area?: string;
      searchQuery?: string;
      includeResolved?: boolean;
      orders?: Array<{ id: string; anchor_complaint_id: string; officer_id: string; status: string }>;
      orderLinksMap?: Map<string, Array<{ complaint_id: string }>>;
      officerNames?: Map<string, string>;
    } = {}
  ): Promise<HeadIndependentComplaintRow[]> {
    await this.syncWithSupabase(deptId);
    const list = this.casesByDept.get(deptId) || [];
    const period = options.period ?? 'today';
    const { startMs, endMs } = getPktPeriodBounds(period);
    const areaFilter = options.area && options.area !== 'All areas' ? options.area : null;
    const query = (options.searchQuery || '').trim().toLowerCase();

    const orderMetaByComplaint = new Map<string, { orderId: string; status: string; officerId: string }>();
    for (const order of options.orders || []) {
      orderMetaByComplaint.set(order.anchor_complaint_id, {
        orderId: order.id,
        status: order.status,
        officerId: order.officer_id,
      });
      const linked = options.orderLinksMap?.get(order.id);
      if (linked) {
        for (const item of linked) {
          orderMetaByComplaint.set(item.complaint_id, {
            orderId: order.id,
            status: order.status,
            officerId: order.officer_id,
          });
        }
      }
    }

    const seenIds = new Set<string>();
    const rows: HeadIndependentComplaintRow[] = [];

    for (const item of list) {
      const report = item.reports[0];
      const complaintId = report?.complaintId || item.id;
      if (seenIds.has(complaintId)) continue;
      seenIds.add(complaintId);

      const status = report?.status || 'assigned';
      if (!options.includeResolved && (status === 'resolved' || status === 'rejected' || item.workStatus === 'completed')) {
        continue;
      }

      const ts = new Date(item.firstReportedAt).getTime();
      if (period !== 'all' && (!Number.isFinite(ts) || ts < startMs || ts > endMs)) {
        continue;
      }

      if (areaFilter && item.locality !== areaFilter) {
        continue;
      }

      const ref = report?.referenceNumber || item.caseNumber;
      const heading = item.title;
      const sanitizedText = report?.sanitizedNarrativePreview || item.summary;
      if (query) {
        const haystack = `${heading} ${ref} ${item.locality} ${item.publicPlace}`.toLowerCase();
        if (!haystack.includes(query)) continue;
      }

      const wo = orderMetaByComplaint.get(complaintId);
      rows.push({
        id: complaintId,
        referenceNumber: ref,
        heading,
        sanitizedText,
        factualSummary: item.summary,
        locality: item.locality,
        publicPlace: item.publicPlace,
        district: item.district,
        issueTypes: [item.issueSubtype],
        status,
        workOrderStatus: (wo?.status as HeadIndependentComplaintRow['workOrderStatus']) ?? null,
        workOrderId: wo?.orderId ?? null,
        assignedOfficerId: wo?.officerId ?? item.assignedStaffId,
        assignedOfficerName: wo?.officerId ? options.officerNames?.get(wo.officerId) || null : null,
        submittedAt: item.firstReportedAt,
        updatedAt: item.lastReportedAt,
        priority: item.priority,
        latitude: (report as any)?.latitude ?? (item as any)?.latitude ?? null,
        longitude: (report as any)?.longitude ?? (item as any)?.longitude ?? null,
        rawText: (report as any)?.sanitizedNarrativePreview ?? item.summary,
        photoUrl: (report as any)?.photoUrl ?? null,
      });
    }

    rows.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    return rows;
  }
}

export const caseOperationsService = new CaseOperationsService();
