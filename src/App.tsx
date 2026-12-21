import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
import type { AppUser } from './types.ts';
import { PortalHeader, type ActivePortalView } from './components/PortalHeader.tsx';
import { EmployeePortal } from './components/EmployeePortal.tsx';
import { RestaurantPortal } from './components/RestaurantPortal.tsx';
import { AdminShell } from './components/admin/AdminShell.tsx';

export default function App() {
  const [activeView, setActiveView] = useState<ActivePortalView>('order');
  const [user, setUser] = useState<AppUser | null>(null);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        return;
      }
      try {
        const res = await authFetch('/api/auth/me');
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setAuthError(data.error || 'Could not verify session.');
          setUser(null);
          return;
        }
        const data = await res.json();
        setUser(data.user);
        setAuthError('');
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Sign-in verification failed.');
        setUser(null);
      }
    });
    return () => unsubscribe();
  }, []);

  const handleSignIn = async () => {
    try {
      setAuthError('');
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.');
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setUser(null);
    setActiveView('order');
  };

  const canSeeStaffPortals = Boolean(user?.canAccessStaffPortals);

  useEffect(() => {
    if (!canSeeStaffPortals && (activeView === 'restaurant' || activeView === 'ops')) {
      setActiveView('order');
    }
  }, [canSeeStaffPortals, activeView]);

  const handleChangeView = (view: ActivePortalView) => {
    if ((view === 'restaurant' || view === 'ops') && !canSeeStaffPortals) {
      setActiveView('order');
      return;
    }
    setActiveView(view);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F5] text-[#141715]">
      <PortalHeader
        activeView={activeView}
        onChangeView={handleChangeView}
        user={user}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
      />

      {authError && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4">
          <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
            {authError}
          </div>
        </div>
      )}

      <div className="flex-1">
        {(activeView === 'order' || activeView === 'track' || !canSeeStaffPortals) && (
          <EmployeePortal
            mode={activeView === 'track' ? 'track' : 'order'}
            user={user}
            onSwitchMode={(m) => handleChangeView(m)}
          />
        )}
        {canSeeStaffPortals && activeView === 'restaurant' && (
          <RestaurantPortal user={user} onSignIn={() => void handleSignIn()} />
        )}
        {canSeeStaffPortals && activeView === 'ops' && (
          <AdminShell
            user={user}
            onSignIn={() => void handleSignIn()}
            onBackToEmployee={() => setActiveView('order')}
          />
        )}
      </div>

      <footer className="border-t border-[#E2E5E1] bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#6A736E]">
          <span>Rwanda Cloud Kitchens · Pilot serving CCI Remera & CCI Kacyiru</span>
          <span>Currency: RWF · Payment verified prior to kitchen preparation</span>
        </div>
      </footer>
    </div>
  );
}
