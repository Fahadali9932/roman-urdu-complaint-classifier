/**
 * Live operational data contract for the approved V19/V20 staff views.
 * No fixture data, hard-coded identities, fabricated coordinates or public evidence URLs.
 * The caller supplies its authenticated browser Supabase client, never a service-role client.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DepartmentId } from '../types';

type StaffRole = 'head' | 'officer';
type OrderRow = {
  id: string; department_id: string; anchor_complaint_id: string; officer_id: string;
  status: string; instructions: string | null; assigned_at: string; started_at: string | null;
  due_at: string; effective_deadline_at: string | null; submitted_at: string | null;
  reviewed_at: string | null; review_note: string | null; rejection_reason: string | null;
  gps_verified: boolean; gps_exception_review: boolean;
  gps_latitude: number | null; gps_longitude: number | null; gps_accuracy_m: number | null;
  gps_distance_m: number | null; evidence_integrity_status: string | null;
  extension_requested_due_at: string | null; extension_reason: string | null;
};
type EvidenceRow = {
  id: string; order_id: string; storage_path: string | null; before_storage_path: string | null;
  submitted_at: string; decision: string; duplicate_warning: boolean;
  latitude: number | null; longitude: number | null; accuracy_m: number | null;
  original_distance_m: number | null; location_result: string | null;
};
type NotificationRow = { id:string; user_id:string; department_id:string; title:string;
  message:string; notification_type:string; is_read:boolean; link_url:string | null; created_at:string; };
type RankingRow = { id:string; officer_id:string; order_id:string; department_id:string;
  event_type:string; points_delta:number; created_at:string; };
type OfficerRow = { user_id:string; display_name:string; employee_id:string | null; staff_username:string | null;
  staff_role:string; membership_status:string; verified_cases:number; on_time_cases:number; overdue_cases:number; };
const DEPARTMENTS = new Set<string>(['kmc','kwsc','kelectric','ssgc','sswmb','sbca']);
const ORDER_COLUMNS = 'id,department_id,anchor_complaint_id,officer_id,status,instructions,assigned_at,started_at,due_at,effective_deadline_at,submitted_at,reviewed_at,review_note,rejection_reason,gps_verified,gps_exception_review,gps_latitude,gps_longitude,gps_accuracy_m,gps_distance_m,evidence_integrity_status,extension_requested_due_at,extension_reason';
const EVIDENCE_COLUMNS = 'id,order_id,storage_path,before_storage_path,submitted_at,decision,duplicate_warning,latitude,longitude,accuracy_m,original_distance_m,location_result';
const rows = <T>(result: {data:unknown;error:unknown}, label:string):T[] => {
  if (result.error || !Array.isArray(result.data)) throw new Error(label+' could not be loaded.');
  return result.data as T[];
};

export class LiveStaffOperations {
  constructor(private readonly client:SupabaseClient) {}

  private async identity(department:DepartmentId, role:StaffRole):Promise<string> {
    if (!DEPARTMENTS.has(department) || (role !== 'head' && role !== 'officer')) throw new Error('Invalid staff scope.');
    const {data,error} = await this.client.auth.getUser();
    if (error || !data.user) throw new Error('Authenticated staff session required.');
    const uid=data.user.id;
    const access=await this.client.rpc('v16_staff_operational_access',{p_user:uid,p_department:department,p_required_role:role});
    if (access.error || access.data!==true) throw new Error('Active MFA-verified staff authorization required.');
    return uid;
  }

  async load(department:DepartmentId, role:StaffRole) {
    const uid=await this.identity(department,role);
    const scopedOrders=this.client.from('department_work_orders').select(ORDER_COLUMNS).eq('department_id',department);
    const orderQuery=role==='officer'?scopedOrders.eq('officer_id',uid):scopedOrders;
    const scopedRank=this.client.from('officer_ranking_events').select('id,officer_id,order_id,department_id,event_type,points_delta,created_at').eq('department_id',department);
    const rankQuery=role==='officer'?scopedRank.eq('officer_id',uid):scopedRank;
    const [orderResult,noticeResult,rankResult,profileResult,directoryResult]=await Promise.all([
      orderQuery.order('assigned_at',{ascending:false}),
      this.client.from('staff_notifications').select('id,user_id,department_id,title,message,notification_type,is_read,link_url,created_at')
        .eq('department_id',department).eq('user_id',uid).order('created_at',{ascending:false}),
      rankQuery.order('created_at',{ascending:false}),
      this.client.from('profiles').select('id,full_name').eq('id',uid).maybeSingle(),
      role==='head'?this.client.rpc('v16_department_officers',{p_department:department}):Promise.resolve({data:[],error:null}),
    ]);
    const orders=rows<OrderRow>(orderResult,'Work orders');
    const notifications=rows<NotificationRow>(noticeResult,'Notifications');
    const rankings=rows<RankingRow>(rankResult,'Rankings');
    const officers=rows<OfficerRow>(directoryResult,'Officer directory');
    if (profileResult.error) throw new Error('Staff profile could not be loaded.');
    const ids=orders.map(order=>order.id);
    const evidence=ids.length?rows<EvidenceRow>(
      await this.client.from('department_work_evidence').select(EVIDENCE_COLUMNS).in('order_id',ids).order('submitted_at',{ascending:false}),
      'Work evidence',
    ):[];
    if ((await this.identity(department,role))!==uid) throw new Error('Staff session changed. Reload required.');
    return {userId:uid,displayName:profileResult.data?.full_name || null,department,role,orders,evidence,notifications,rankings,officers};
  }

  async signedEvidence(department:DepartmentId,role:StaffRole,orderId:string,evidenceId:string,side:'before'|'after'):Promise<string|null> {
    const uid=await this.identity(department,role);
    const orderScope=this.client.from('department_work_orders').select('id').eq('department_id',department).eq('id',orderId);
    const order=await (role==='officer'?orderScope.eq('officer_id',uid):orderScope).maybeSingle();
    if (order.error || !order.data) throw new Error('Work order not available.');
    const evidence=await this.client.from('department_work_evidence').select('storage_path,before_storage_path').eq('order_id',orderId).eq('id',evidenceId).maybeSingle();
    if(evidence.error || !evidence.data) throw new Error('Evidence not available.');
    const path=side==='before'?evidence.data.before_storage_path:evidence.data.storage_path;
    if(!path) return null;
    const permitted=await this.client.rpc('v1318_can_download_proof',{p_path:path});
    if(permitted.error || permitted.data!==true || (await this.identity(department,role))!==uid) throw new Error('Evidence access denied.');
    const signed=await this.client.storage.from('department-work-proof-private').createSignedUrl(path,120);
    if(signed.error || !signed.data?.signedUrl) throw new Error('Private evidence URL unavailable.');
    return signed.data.signedUrl;
  }
}
