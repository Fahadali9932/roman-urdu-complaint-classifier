import React, { useState, useEffect, useMemo } from 'react';
import type { NavTabOption } from './StaffPortalLayout';
import { V20PortalLayout } from '../v20/V20PortalLayout';
import { V20LandingPage } from '../v20/V20LandingPage';
import { V20DashboardPage } from '../v20/V20DashboardPage';
import '../../v20-atmospheric.css';
import { OfficerComplaintsView } from './OfficerComplaintsView';
import { OfficerWorkView } from './OfficerWorkView';
import { OfficerPerformanceView } from './OfficerPerformanceView';
import { OfficerNotificationsView, type OfficerNotificationItem } from './OfficerNotificationsView';
import { OfficerProfileView } from './OfficerProfileView';
import { useDepartmentAuth } from '../../../../context/DepartmentAuthContext';
import { useDepartmentAtmosphereEffect } from '../../hooks/useCivicTheme';
import {
  fieldOperations,
  isLocalFieldDemo,
  type DepartmentWorkOrder,
  type DepartmentOfficer,
} from '../../services/fieldOperations';
import { type HeadIndependentComplaintRow, caseOperationsService } from '../../../../services/CaseOperationsService';

export interface V19OfficerPortalViewProps {
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  username: string;
  themeMode: 'light' | 'dark';
  onToggleTheme: () => void;
  onSignOut: () => void;
  onOpenPasswordModal: () => void;
  initialTab?: string;
}

export const V19OfficerPortalView: React.FC<V19OfficerPortalViewProps> = ({
  departmentId,
  departmentCode,
  departmentName,
  username,
  themeMode,
  onToggleTheme,
  onSignOut,
  onOpenPasswordModal,
  initialTab = 'home',
}) => {
  const auth = useDepartmentAuth();
  const session = auth?.session;
  const [loadError, setLoadError] = useState(false);
  const [warnings, setWarnings] = useState<Array<{id: string; reason: string; issuedAt: string}>>([]);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [orders, setOrders] = useState<DepartmentWorkOrder[]>([]);
  const [complaints, setComplaints] = useState<HeadIndependentComplaintRow[]>([]);
  const [officerProfile, setOfficerProfile] = useState<DepartmentOfficer | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  // Notifications State
  const [notifications, setNotifications] = useState<OfficerNotificationItem[]>([]);

  // Load operational data
  useEffect(() => {
    let active = true;

    setLoadError(false);
    setIsLoading(true);
    const load = async () => {
      let officerId = session?.role === 'officer' && session.departmentId === departmentId ? session.userId : undefined;
      let demoProfile: DepartmentOfficer | undefined;
      if (isLocalFieldDemo() && !officerId) {
        const directory = await fieldOperations.officersDirectory(departmentId);
        demoProfile = directory.find(o => o.staff_username === username || o.user_id === username);
        officerId = demoProfile?.user_id;
      }
      if (!officerId) throw new Error('Verified officer identity required');
      const [orderRows, linksMap, notifRows, profile, ranking, warningRows] = await Promise.all([
        fieldOperations.orders(departmentId),
        fieldOperations.orderLinksMap(departmentId),
        fieldOperations.fetchNotifications(departmentId, officerId),
        fieldOperations.fetchOfficerProfile(officerId),
        fieldOperations.fetchRankingEvents(officerId),
        fieldOperations.fetchOfficerWarnings(departmentId, officerId),
      ]);
      if (!active) return;
      const officerOrders = orderRows.filter(o => o.officer_id === officerId && o.department_id === departmentId);
      const allowedOrderIds = new Set(officerOrders.map(o => o.id));
      const allowedComplaintIds = new Set(officerOrders.map(o => o.anchor_complaint_id));
      for (const id of allowedOrderIds) for (const link of linksMap.get(id) ?? []) allowedComplaintIds.add(link.complaint_id);
      const currentOfficer: DepartmentOfficer = {
        user_id: officerId, display_name: profile?.full_name || session?.displayName || demoProfile?.display_name || username,
        employee_id: profile?.employee_id || demoProfile?.employee_id, staff_username: session?.username || username,
        staff_role: 'officer', membership_status: 'active',
        active_cases: officerOrders.filter(o => o.status !== 'verified').length,
        verified_cases: officerOrders.filter(o => o.status === 'verified').length,
        on_time_cases: new Set(ranking.filter(e => e.officer_id === officerId && e.department_id === departmentId && e.event_type === 'on_time_completion' && e.order_id && allowedOrderIds.has(e.order_id)).map(e => e.order_id)).size,
        overdue_cases: officerOrders.filter(o => o.status !== 'verified' && new Date(o.effective_deadline_at || o.due_at).getTime() < Date.now()).length,
        disputed_cases: officerOrders.filter(o => o.citizen_dispute_pending).length,
      };
      const complaintItems = await caseOperationsService.listIndependentComplaintsForHead(departmentId as any, {
        period: 'all', includeResolved: true, orders: officerOrders, orderLinksMap: linksMap,
        officerNames: new Map([[officerId, currentOfficer.display_name]]),
      });
      if (!active) return;
      setOfficerProfile(currentOfficer);
      setOrders(officerOrders);
      setComplaints(complaintItems.filter(c => allowedComplaintIds.has(c.id)));
      setWarnings(warningRows.filter(w => w.officer_id === officerId).map(w => ({ id: w.id, reason: w.reason, issuedAt: w.issued_at })));
      setNotifications(notifRows.filter(n => n.user_id === officerId).map(n => ({
        id: n.id, title: n.title, message: n.message,
        type: (n.notification_type === 'general' ? 'assignment' : n.notification_type) as OfficerNotificationItem['type'],
        createdAt: n.created_at, read: n.is_read,
        orderId: n.link_url?.includes('order') ? n.link_url : undefined,
      })));
      setIsLoading(false);
    };
    void load().catch(() => {
      if (active) { setOrders([]); setComplaints([]); setNotifications([]); setOfficerProfile(null); setWarnings([]); setLoadError(true); setIsLoading(false); }
    });
    return () => {
      active = false;
    };
  }, [departmentId, username, session?.userId, session?.role, session?.departmentId, session?.displayName, session?.username, reloadKey]);

  // Derived counts for tabs
  const assignedNotStartedCount = useMemo(() => {
    return orders.filter((o) => o.status === 'assigned' && !o.started_at).length;
  }, [orders]);

  const activeWorkCount = useMemo(() => {
    return orders.filter(
      (o) => o.status === 'in_progress' || (Boolean(o.started_at) && o.status !== 'verified')
    ).length;
  }, [orders]);

  const unreadNotifCount = useMemo(() => {
    return notifications.filter((n) => !n.read).length;
  }, [notifications]);

  // Officer Navigation Tabs
  const officerTabs: NavTabOption[] = [
    { id: 'home', label: 'Home' },
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'complaints', label: 'Assigned', badge: assignedNotStartedCount },
    { id: 'work', label: 'Work', badge: activeWorkCount },
    { id: 'performance', label: 'Scorecard' },
    { id: 'notifications', label: 'Notices', badge: unreadNotifCount },
    { id: 'profile', label: 'Profile' },
  ];

  // Action: Start Working (sets started_at and transitions to in_progress with commencement deadline)
  const handleStartWork = async (orderId: string) => {
    await fieldOperations.startWorkOrder(orderId);
    setReloadKey((k) => k + 1);
    // Switch to active work console
    setActiveTab('work');
  };

  // Action: Submit Work Completion
  const handleSubmitCompletion = async (
    orderId: string,
    evidenceFile: File,
    gps: { latitude: number; longitude: number; accuracy: number; distanceM?: number; verificationId?: string }
  ) => {
    const storagePath = `proofs/${departmentCode}/${orderId}_${Date.now()}.jpg`;
    const res = await fieldOperations.submitWorkCompletion(
      orderId,
      storagePath,
      {
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracy: gps.accuracy,
        verificationId: gps.verificationId,
      },
      evidenceFile
    );

    // Add notification
    setNotifications((prev) => [
      {
        id: `notif-${Date.now()}`,
        title: res.gpsVerified ? 'Resolution Submitted (GPS Verified)' : 'Resolution Submitted (Exception Review)',
        message: `Order #${orderId.slice(0, 8)} submitted. ${res.gpsVerified ? `Site proximity verified (${res.distanceMeters ?? 0}m).` : 'Proximity requires supervisor exception review.'}`,
        type: 'verification',
        createdAt: new Date().toISOString(),
        read: false,
        orderId,
      },
      ...prev,
    ]);

    setReloadKey((k) => k + 1);
  };

  // Action: Request More Time
  const handleRequestMoreTime = async (orderId: string, additionalHours: number, reason: string) => {
    const targetDue = new Date(Date.now() + additionalHours * 3600000).toISOString();
    await fieldOperations.requestExtension(orderId, targetDue, reason);

    setNotifications((prev) => [
      {
        id: `notif-${Date.now()}`,
        title: 'Deadline Extension Requested',
        message: `Requested +${additionalHours} hours for order #${orderId.slice(0, 8)}. Awaiting HOD decision.`,
        type: 'deadline',
        createdAt: new Date().toISOString(),
        read: false,
        orderId,
      },
      ...prev,
    ]);

    setReloadKey((k) => k + 1);
  };

  const effectiveStaffName = session?.displayName || officerProfile?.display_name || username;

  useDepartmentAtmosphereEffect(departmentCode);

  if (loadError) return <V20PortalLayout departmentCode={departmentCode} departmentName={departmentName} role="officer" username={effectiveStaffName} themeMode={themeMode} onToggleTheme={onToggleTheme} onSignOut={onSignOut} activeTab={activeTab} onSelectTab={setActiveTab} tabs={officerTabs}><div className="v19-glass-card" role="alert" style={{ padding: 20 }}>Officer data could not be loaded. <button type="button" onClick={() => setReloadKey(k => k + 1)}>Retry</button></div></V20PortalLayout>;

  return (
    <V20PortalLayout
      departmentCode={departmentCode}
      departmentName={departmentName}
      role="officer"
      username={effectiveStaffName}
      themeMode={themeMode}
      tabs={officerTabs}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      onToggleTheme={onToggleTheme}
      onSignOut={onSignOut}
      unreadNotifications={unreadNotifCount}
      onOpenNotifications={() => setActiveTab('notifications')}
    >
      <>
        {activeTab === 'home' && (
          <V20LandingPage
            departmentCode={departmentCode}
            departmentName={departmentName}
            role="officer"
            staffName={effectiveStaffName}
            onNavigateToDashboard={() => setActiveTab('dashboard')}
            onNavigateToComplaints={() => setActiveTab('complaints')}
          />
        )}

        {activeTab === 'dashboard' && (
          <V20DashboardPage
            departmentCode={departmentCode}
            departmentName={departmentName}
            role="officer"
            totalActiveCases={orders.filter((o) => o.status !== 'verified').length}
            totalSolvedCases={orders.filter((o) => o.status === 'verified').length}
            inProgressCount={orders.filter((o) => o.status === 'in_progress').length}
            pendingCount={orders.filter((o) => o.status === 'assigned' && !o.started_at).length}
            verificationCount={orders.filter((o) => o.status === 'pending_review').length}
            records={orders.map((o) => ({
              timestamp: o.assigned_at || new Date().toISOString(),
              status: o.status === 'verified'
                ? 'solved'
                : o.status === 'in_progress'
                ? 'progress'
                : o.status === 'pending_review'
                ? 'verification'
                : 'pending',
            }))}
            isLoading={isLoading}
          />
        )}

        {activeTab === 'complaints' && (
          <OfficerComplaintsView
            departmentCode={departmentCode}
            orders={orders}
            complaints={complaints}
            onStartWork={handleStartWork}
            isLoading={isLoading}
          />
        )}

        {activeTab === 'work' && (
          <OfficerWorkView
            departmentCode={departmentCode}
            orders={orders}
            complaints={complaints}
            onSubmitCompletion={handleSubmitCompletion}
            onRequestMoreTime={handleRequestMoreTime}
            onStartWork={handleStartWork}
            isLoading={isLoading}
          />
        )}

        {activeTab === 'performance' && (
          <OfficerPerformanceView
            departmentCode={departmentCode}
            departmentName={departmentName}
            officer={officerProfile}
            orders={orders}
            warnings={warnings}
          />
        )}

        {activeTab === 'notifications' && (
          <OfficerNotificationsView
            notifications={notifications}
            onMarkAsRead={async (id) => {
              setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
              await fieldOperations.markNotificationRead(id).catch(() => null);
            }}
            onMarkAllAsRead={async () => {
              setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
              const unreadNotifs = notifications.filter((n) => !n.read);
              if (unreadNotifs.length > 0) {
                await Promise.all(
                  unreadNotifs.map((n) => fieldOperations.markNotificationRead(n.id).catch(() => null))
                );
              }
            }}
            onNavigateToOrder={(_orderId) => {
              setActiveTab('work');
            }}
          />
        )}

        {activeTab === 'profile' && (
          <OfficerProfileView
            departmentCode={departmentCode}
            departmentName={departmentName}
            officerName={effectiveStaffName}
            employeeId={officerProfile?.employee_id || undefined}
            staffUsername={username}
            onSignOut={onSignOut}
            onOpenPasswordModal={onOpenPasswordModal}
          />
        )}
      </>
    </V20PortalLayout>
  );
};
