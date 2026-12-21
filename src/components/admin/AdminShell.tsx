import { useState } from 'react';
import {
  AlertTriangle,
  ClipboardList,
  CreditCard,
  FileText,
  Layers,
  LayoutDashboard,
  Lock,
  Mail,
  Settings,
  ShieldCheck,
  Store,
  Truck,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import type { AppUser } from '../../types.ts';
import { DashboardTab } from './DashboardTab.tsx';
import { EmergenciesTab } from './EmergenciesTab.tsx';
import { ClusteringTab } from './ClusteringTab.tsx';
import { OrdersTab } from './OrdersTab.tsx';
import { PaymentsTab } from './PaymentsTab.tsx';
import { DeliveriesTab } from './DeliveriesTab.tsx';
import { GmailTab } from './GmailTab.tsx';
import {
  AuditLogsTab,
  EmployeesTab,
  MenuTab,
  RestaurantsTab,
  SettingsTab,
  SupervisorsTab,
} from './ManagementTabs.tsx';

interface AdminShellProps {
  user: AppUser | null;
  onSignIn: () => void;
  onBackToEmployee: () => void;
}

export function AdminShell({ user, onSignIn, onBackToEmployee }: AdminShellProps) {
  const [activeTab, setActiveTab] = useState('dashboard');

  if (!user) {
    return (
      <main className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-[#E2E5E1] rounded-2xl p-8 space-y-4">
          <div className="w-11 h-11 rounded-xl bg-[#EFF5F2] text-[#0F4C3A] flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="text-2xl font-bold text-[#141715]">Operations & Super Admin</h1>
          <p className="text-sm text-[#4B544F] leading-relaxed">
            Sign in with your authorized Google account. Super Admin ownership privileges are enforced server-side exclusively for the platform owner.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="min-h-[44px] px-6 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A372A] cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      </main>
    );
  }

  const hasOpsAccess =
    user.isOwner || user.roles.includes('super_admin') || user.roles.includes('supervisor');

  if (!hasOpsAccess) {
    return (
      <main className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-[#FCA5A5] rounded-2xl p-8 space-y-4">
          <div className="w-11 h-11 rounded-xl bg-[#FEF2F2] text-[#B91C1C] flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-bold text-[#141715]">Access Denied</h1>
          <p className="text-sm text-[#4B544F]">
            Signed in as <strong className="font-mono text-[#141715]">{user.email}</strong>. This account does not have Supervisor or Owner Super Admin authorization.
          </p>
          <button
            type="button"
            onClick={onBackToEmployee}
            className="min-h-[42px] px-5 rounded-lg bg-[#141715] text-white text-sm font-medium cursor-pointer"
          >
            Return to Employee Ordering
          </button>
        </div>
      </main>
    );
  }

  const navItems = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, ownerOnly: false },
    { id: 'emergencies', label: 'Emergencies', icon: AlertTriangle, ownerOnly: false },
    { id: 'clustering', label: 'Clustering', icon: Layers, ownerOnly: false },
    { id: 'orders', label: 'Orders', icon: ClipboardList, ownerOnly: false },
    { id: 'gmail', label: 'Gmail Alerts', icon: Mail, ownerOnly: false },
    { id: 'payments', label: 'Payments', icon: CreditCard, ownerOnly: false },
    { id: 'deliveries', label: 'Deliveries', icon: Truck, ownerOnly: false },
    { id: 'restaurants', label: 'Restaurants', icon: Store, ownerOnly: false },
    { id: 'menu', label: 'Menu', icon: UtensilsCrossed, ownerOnly: false },
    { id: 'employees', label: 'Employees', icon: Users, ownerOnly: false },
    { id: 'supervisors', label: 'Supervisors', icon: ShieldCheck, ownerOnly: true },
    { id: 'settings', label: 'Settings', icon: Settings, ownerOnly: false },
    { id: 'audit', label: 'Audit Logs', icon: FileText, ownerOnly: true },
  ].filter((item) => !item.ownerOnly || user.isOwner);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row gap-6">
      {/* Sidebar Navigation */}
      <aside className="lg:w-56 shrink-0">
        <div className="bg-white border border-[#E2E5E1] rounded-2xl p-3 space-y-1 lg:sticky lg:top-20">
          <div className="px-3 py-2 border-b border-[#ECEFEA] mb-1">
            <div className="text-xs font-semibold text-[#141715] truncate">{user.fullName}</div>
            <div className="text-[11px] font-mono text-[#0F4C3A]">
              {user.isOwner ? 'Owner · Super Admin' : user.primaryRole.replace(/_/g, ' ')}
            </div>
          </div>
          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`min-h-[40px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0F4C3A] text-white'
                      : 'text-[#4B544F] hover:bg-[#F3F5F2] hover:text-[#141715]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Main Content Area */}
      <section className="flex-1 min-w-0">
        {activeTab === 'dashboard' && <DashboardTab user={user} onNavigate={setActiveTab} />}
        {activeTab === 'emergencies' && <EmergenciesTab user={user} />}
        {activeTab === 'clustering' && <ClusteringTab user={user} />}
        {activeTab === 'orders' && <OrdersTab user={user} />}
        {activeTab === 'gmail' && <GmailTab user={user} />}
        {activeTab === 'payments' && <PaymentsTab user={user} />}
        {activeTab === 'deliveries' && <DeliveriesTab />}
        {activeTab === 'restaurants' && <RestaurantsTab user={user} />}
        {activeTab === 'menu' && <MenuTab user={user} />}
        {activeTab === 'employees' && <EmployeesTab user={user} />}
        {activeTab === 'supervisors' && user.isOwner && <SupervisorsTab />}
        {activeTab === 'settings' && <SettingsTab user={user} />}
        {activeTab === 'audit' && user.isOwner && <AuditLogsTab />}
      </section>
    </div>
  );
}
