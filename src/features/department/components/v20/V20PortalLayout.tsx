import React from 'react';
import { Bell, Moon, Sun, LogOut } from 'lucide-react';
import { useDeviceSupport } from '../../device';
import { TopEdgeMorphingNav, type V20NavOption } from './TopEdgeMorphingNav';
import { V20CursorSpotlight } from './V20CursorSpotlight';
import { canonicalizeDepartmentKey } from '../../services/departmentThemes';

export interface V20PortalLayoutProps {
  departmentCode: string;
  departmentName: string;
  role: 'head' | 'officer';
  username: string;
  themeMode: 'dark' | 'light';
  onToggleTheme: () => void;
  onSignOut: () => void;
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  tabs?: V20NavOption[];
  unreadNotifications?: number;
  onOpenNotifications?: () => void;
  children: React.ReactNode;
}

export const V20PortalLayout: React.FC<V20PortalLayoutProps> = ({
  departmentCode,
  departmentName,
  role,
  username,
  themeMode,
  onToggleTheme,
  onSignOut,
  activeTab,
  onSelectTab,
  tabs,
  unreadNotifications = 0,
  onOpenNotifications,
  children,
}) => {
  const canonicalDept = canonicalizeDepartmentKey(departmentCode);
  const { isDesktop } = useDeviceSupport();
  const mobileTabs = [...(tabs ?? []), ...(role === 'head' && !(tabs ?? []).some(t => t.id === 'notifications') ? [{id:'notifications',label:'Notices',badge:unreadNotifications}] : [])];

  return (
    <div
      className={`v20-portal-root ${themeMode === 'light' ? 'v20-light-mode' : ''}`}
      data-dept={canonicalDept}
      data-theme={themeMode}
      data-role={role}
      data-username={username}
      data-testid="v20-portal-root"
      data-shell-testid="v19-staff-portal-shell"
    >
      {/* 1. Persistent Continuous Departmental Atmospheric Background */}
      <div className="v20-atmospheric-background" aria-hidden="true" />

      {/* 1b. Smooth Cursor Spotlight Glow Layer */}
      <V20CursorSpotlight themeMode={themeMode} departmentCode={canonicalDept} />

      {/* 2. Top-Edge Morphing Notch Navigation */}
      {isDesktop ? <TopEdgeMorphingNav
        departmentCode={departmentCode}
        departmentName={departmentName}
        role={role}
        activeTab={activeTab}
        onSelectTab={onSelectTab}
        themeMode={themeMode}
        onToggleTheme={onToggleTheme}
        onSignOut={onSignOut}
        tabs={tabs}
        unreadNotifications={unreadNotifications}
        onOpenNotifications={onOpenNotifications}
      /> : <header className="v34-mobile-staff-header">
        <div className="v34-mobile-staff-brand">
          <div><strong>Awaaz-e-Awam</strong><span>{departmentCode} · {role === 'head' ? 'Head' : 'Officer'}</span></div>
          <div className="v34-mobile-staff-controls">
            <button type="button" aria-label="Toggle theme" data-testid="v20-theme-toggle" onClick={onToggleTheme}>{themeMode === 'dark' ? <Sun size={18}/> : <Moon size={18}/>}</button>
            <button type="button" aria-label="Sign out" data-testid="v20-signout-btn" onClick={onSignOut}><LogOut size={18}/></button>
          </div>
        </div>
        <nav className="v34-mobile-staff-nav" aria-label="Department Navigation">
          {mobileTabs.map(tab => <button type="button" key={tab.id} aria-current={activeTab === tab.id ? 'page' : undefined}
            data-testid={`v20-nav-btn-${tab.id}`} onClick={() => onSelectTab(tab.id)}>
            {tab.id === 'notifications' && <Bell size={13}/>}<span>{tab.label}</span>{Boolean(tab.badge) && <small>{tab.badge}</small>}
          </button>)}
        </nav>
      </header>}

      {/* 3. Active Destination Content with Unified Layout Containment */}
      <div id="v20-portal-content" className={`v20-portal-content ${isDesktop ? "" : "v34-mobile-staff-content"}`} data-active-tab={activeTab}>
        {activeTab === 'home' || activeTab === 'dashboard' ? (
          children
        ) : (
          <div className="v20-page-container v20-operational-container">
            {children}
          </div>
        )}
      </div>
    </div>
  );
};
