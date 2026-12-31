
import { useEffect, useState } from 'react';

import {
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  verifyBeforeUpdateEmail,
  updateProfile,
  reload
} from 'firebase/auth';

import { firebaseAuth, firebaseConfigured } from './firebase';

import {
  LayoutDashboard,
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
  LogOut,
  Plus,
  Trash2,
  Church,
  Wallet,
  TrendingUp,
  Users,
  History,
  Download,
  UserPlus,
  RefreshCw,
  Settings,
  Lock,
  Mail,
  User
} from 'lucide-react';

const api = async (path, options = {}) => {
  const token = firebaseAuth?.currentUser
    ? await firebaseAuth.currentUser.getIdToken()
    : null;

  const response = await fetch(
  `${import.meta.env.VITE_API_URL}/api${path}`,
  {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || `Request failed (${response.status})`);
  }

  return data;
};

const currency = n =>
  new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'EUR'
  }).format(Number(n || 0));

const roleName = role => ({
  admin: 'Super Admin',
  super_admin: 'Super Admin',
  finance_admin: 'Finance Admin',
  viewer: 'Viewer'
}[role] || role);

const dateValue = value => {
  if (!value) return '—';

  if (value._seconds) {
    return new Date(value._seconds * 1000).toLocaleString();
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString();
};

export default function App() {
  const [setupRequired, setSetupRequired] = useState(null);
  const [user, setUser] = useState(null);
  const [page, setPage] = useState('dashboard');

  const [data, setData] = useState({
    totals: {},
    transactions: []
  });

  const [transactions, setTransactions] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const [form, setForm] = useState({
    name: '',
    email: '',
    password: ''
  });

  const [entry, setEntry] = useState({
    type: 'income',
    amount: '',
    category: '',
    description: '',
    date: new Date().toISOString().slice(0, 10)
  });

  const [adminForm, setAdminForm] = useState({
    name: '',
    email: '',
    role: 'finance_admin'
  });

  const [invitationLink, setInvitationLink] = useState('');

  const [profileForm, setProfileForm] = useState({
    name: '',
    newEmail: '',
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });

  const isSuperAdmin = ['admin', 'super_admin'].includes(user?.role);
  const canManageFinance = isSuperAdmin || user?.role === 'finance_admin';

  useEffect(() => {
    api('/auth/status')
      .then(result => setSetupRequired(result.setupRequired))
      .catch(e => setError(e.message));
  }, []);

  async function load() {
    const dashboard = await api('/dashboard');
    const transactionData = await api('/transactions');

    setData(dashboard);
    setTransactions(transactionData.transactions || []);
  }

  async function loadAdmins() {
    const result = await api('/admins');
    setAdmins(result.admins || []);
  }

  async function loadAudit() {
    const result = await api('/audit-logs');
    setAuditLogs(result.logs || []);
  }

  async function refreshProfile() {
    await reload(firebaseAuth.currentUser);
    await firebaseAuth.currentUser.getIdToken(true);

    const result = await api('/auth/me');

    setUser(result.user);

    setProfileForm(previous => ({
      ...previous,
      name: result.user.name || '',
      newEmail: '',
      currentPassword: '',
      newPassword: '',
      confirmPassword: ''
    }));

    return result.user;
  }

  useEffect(() => {
    if (user) {
      load().catch(e => setError(e.message));
    }
  }, [user]);

  useEffect(() => {
    if (!user || !isSuperAdmin) return;

    if (page === 'admins') {
      loadAdmins().catch(e => setError(e.message));
    }

    if (page === 'audit') {
      loadAudit().catch(e => setError(e.message));
    }

    if (page === 'settings') {
      setProfileForm(previous => ({
        ...previous,
        name: user.name || '',
        newEmail: '',
        currentPassword: '',
        newPassword: '',
        confirmPassword: ''
      }));
    }
  }, [page, user]);

  async function submitAuth(e) {
    e.preventDefault();
    setBusy(true);
    setError('');

    try {
      if (setupRequired) {
        const result = await api('/auth/setup', {
          method: 'POST',
          body: JSON.stringify(form)
        });

        await signInWithCustomToken(firebaseAuth, result.customToken);

        const profile = await api('/auth/me');
        setUser(profile.user);
      } else {
        await signInWithEmailAndPassword(
          firebaseAuth,
          form.email,
          form.password
        );

        const profile = await api('/auth/me');
        setUser(profile.user);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveEntry(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);

    try {
      await api('/transactions', {
        method: 'POST',
        body: JSON.stringify(entry)
      });

      setEntry({
        ...entry,
        amount: '',
        category: '',
        description: ''
      });

      await load();
      setPage('transactions');
      setSuccess('Transaction successfully recorded.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id) {
    if (!confirm('Are you sure you want to delete this transaction?')) {
      return;
    }

    try {
      await api(`/transactions/${id}`, {
        method: 'DELETE'
      });

      await load();
      setSuccess('Transaction deleted.');
    } catch (e) {
      setError(e.message);
    }
  }

  async function createAdmin(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    setInvitationLink('');

    try {
      const result = await api('/admins', {
        method: 'POST',
        body: JSON.stringify(adminForm)
      });

      setInvitationLink(result.passwordSetupLink);
      setSuccess(result.message);

      setAdminForm({
        name: '',
        email: '',
        role: 'finance_admin'
      });

      await loadAdmins();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(uid, role) {
    try {
      await api(`/admins/${uid}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role })
      });

      await loadAdmins();
      setSuccess('Administrator role updated.');
    } catch (e) {
      setError(e.message);
    }
  }

  async function suspendAdmin(admin) {
    if (!confirm(`Suspend ${admin.name}? They will lose access.`)) {
      return;
    }

    try {
      await api(`/admins/${admin.uid}/suspend`, {
        method: 'PATCH'
      });

      await loadAdmins();
      setSuccess('Account suspended.');
    } catch (e) {
      setError(e.message);
    }
  }

  async function reactivateAdmin(admin) {
    try {
      await api(`/admins/${admin.uid}/reactivate`, {
        method: 'PATCH'
      });

      await loadAdmins();
      setSuccess('Account reactivated.');
    } catch (e) {
      setError(e.message);
    }
  }

  async function deleteAdmin(admin) {
    if (
      !confirm(
        `Permanently delete ${admin.name} (${admin.email})? This cannot be undone.`
      )
    ) {
      return;
    }

    try {
      await api(`/admins/${admin.uid}`, {
        method: 'DELETE'
      });

      await loadAdmins();
      setSuccess('Administrator permanently deleted.');
    } catch (e) {
      setError(e.message);
    }
  }

  // UPDATE SUPER ADMIN NAME

  async function saveProfile(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const result = await api('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: profileForm.name
        })
      });

      await updateProfile(firebaseAuth.currentUser, {
        displayName: profileForm.name.trim()
      });

      setUser(previous => ({
        ...previous,
        name: result.name
      }));

      setSuccess('Your display name has been updated.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  // CHANGE SUPER ADMIN PASSWORD

  async function changePassword(e) {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (profileForm.newPassword.length < 8) {
      setError('Your new password must contain at least 8 characters.');
      return;
    }

    if (profileForm.newPassword !== profileForm.confirmPassword) {
      setError('The new passwords do not match.');
      return;
    }

    if (!profileForm.currentPassword) {
      setError('Enter your current password.');
      return;
    }

    setBusy(true);

    try {
      const currentUser = firebaseAuth.currentUser;

      const credential = EmailAuthProvider.credential(
        currentUser.email,
        profileForm.currentPassword
      );

      await reauthenticateWithCredential(currentUser, credential);

      await updatePassword(
        currentUser,
        profileForm.newPassword
      );

      setProfileForm(previous => ({
        ...previous,
        currentPassword: '',
        newPassword: '',
        confirmPassword: ''
      }));

      setSuccess(
        'Your password has been changed successfully. Please keep your new password secure.'
      );
    } catch (e) {
      if (e.code === 'auth/wrong-password' ||
          e.code === 'auth/invalid-credential') {
        setError('Your current password is incorrect.');
      } else if (e.code === 'auth/weak-password') {
        setError('The new password is too weak.');
      } else {
        setError(e.message);
      }
    } finally {
      setBusy(false);
    }
  }

  // REQUEST EMAIL ADDRESS CHANGE

  async function changeEmail(e) {
    e.preventDefault();
    setError('');
    setSuccess('');

    const newEmail = profileForm.newEmail.trim().toLowerCase();

    if (!newEmail) {
      setError('Enter your new email address.');
      return;
    }

    if (newEmail === firebaseAuth.currentUser.email.toLowerCase()) {
      setError('Your new email is the same as your current email.');
      return;
    }

    if (!profileForm.currentPassword) {
      setError('Enter your current password to confirm this change.');
      return;
    }

    setBusy(true);

    try {
      const currentUser = firebaseAuth.currentUser;

      const credential = EmailAuthProvider.credential(
        currentUser.email,
        profileForm.currentPassword
      );

      await reauthenticateWithCredential(currentUser, credential);

      await verifyBeforeUpdateEmail(currentUser, newEmail);

      setProfileForm(previous => ({
        ...previous,
        newEmail: '',
        currentPassword: ''
      }));

      setSuccess(
        `A verification email has been sent to ${newEmail}. Open that email and follow the link to confirm the change. Your login email will remain unchanged until verification is completed.`
      );
    } catch (e) {
      if (e.code === 'auth/email-already-in-use') {
        setError('That email address is already associated with another account.');
      } else if (e.code === 'auth/invalid-email') {
        setError('Please enter a valid email address.');
      } else if (e.code === 'auth/wrong-password' ||
                 e.code === 'auth/invalid-credential') {
        setError('Your current password is incorrect.');
      } else if (e.code === 'auth/requires-recent-login') {
        setError('Please sign out and sign in again before changing your email.');
      } else {
        setError(e.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function checkEmailChange() {
    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const updatedUser = await refreshProfile();

      setSuccess(
        `Your account details have been refreshed. Current login email: ${updatedUser.email}`
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await signOut(firebaseAuth);
    setUser(null);
    setPage('dashboard');
  }

  function downloadPDF() {
    window.print();
  }

  if (!firebaseConfigured) {
    return (
      <div className="setup-screen">
        <div className="auth-card">
          <Church size={34} />
          <h1>Firebase configuration needed</h1>
          <p>
            Add your Firebase web app settings to client/.env
            and your Firebase Admin service account to server/.env.
          </p>
        </div>
      </div>
    );
  }

  if (setupRequired === null) {
    return (
      <div className="setup-screen">
        <div className="auth-card">
          <Church size={34} />
          <h1>Loading finance system</h1>
          <p>Please wait while we connect to Firebase.</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="setup-screen">
        <form className="auth-card" onSubmit={submitAuth}>
          <img
            className="logo"
            src="/images/the-fisher-ministries-logo.png"
            alt="The Fisher Ministries"
          />

          <span className="eyebrow">
            CHURCH FINANCE MANAGEMENT
          </span>

          <h1>
            {setupRequired ? 'Create administrator' : 'Welcome back'}
          </h1>

          <p>
            {setupRequired
              ? 'Set up the first administrator account to get started.'
              : 'Sign in to manage church finances.'}
          </p>

          {setupRequired && (
            <label>
              Full name
              <input
                required
                value={form.name}
                onChange={e =>
                  setForm({ ...form, name: e.target.value })
                }
                placeholder="Administrator name"
              />
            </label>
          )}

          <label>
            Email address
            <input
              required
              type="email"
              value={form.email}
              onChange={e =>
                setForm({ ...form, email: e.target.value })
              }
              placeholder="you@example.com"
            />
          </label>

          <label>
            Password
            <input
              required
              minLength="8"
              type="password"
              value={form.password}
              onChange={e =>
                setForm({ ...form, password: e.target.value })
              }
              placeholder="At least 8 characters"
            />
          </label>

          {error && <div className="error">{error}</div>}

          <button className="primary full" disabled={busy}>
            {busy
              ? 'Please wait...'
              : setupRequired
                ? 'Create administrator'
                : 'Sign in'}
          </button>

          <small>
            Secure access powered by Firebase Authentication.
          </small>
        </form>
      </div>
    );
  }

  const total = data.totals || {};

  const rows =
    page === 'income'
      ? transactions.filter(t => t.type === 'income')
      : page === 'expenses'
        ? transactions.filter(t => t.type === 'expense')
        : transactions;

  const pageTitles = {
    dashboard: 'Financial overview',
    income: 'Income records',
    expenses: 'Expense records',
    transactions: 'All transactions',
    add: 'Add transaction',
    admins: 'Administrator management',
    audit: 'Audit history',
    settings: 'Super Admin account settings'
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img
            src="/images/the-fisher-ministries-logo.png"
            alt="The Fisher Ministries"
          />

          <div>
            <b>The Fisher</b>
            <small>MINISTRIES FINANCE</small>
          </div>
        </div>

        <div className="nav-label">WORKSPACE</div>

        <button
          className={page === 'dashboard' ? 'nav active' : 'nav'}
          onClick={() => setPage('dashboard')}
        >
          <LayoutDashboard />
          Dashboard
        </button>

        <button
          className={page === 'income' ? 'nav active' : 'nav'}
          onClick={() => setPage('income')}
        >
          <ArrowDownLeft />
          Income
        </button>

        <button
          className={page === 'expenses' ? 'nav active' : 'nav'}
          onClick={() => setPage('expenses')}
        >
          <ArrowUpRight />
          Expenses
        </button>

        <button
          className={page === 'transactions' ? 'nav active' : 'nav'}
          onClick={() => setPage('transactions')}
        >
          <FileText />
          Transactions
        </button>

        {canManageFinance && (
          <button
            className={page === 'add' ? 'nav active' : 'nav'}
            onClick={() => setPage('add')}
          >
            <Plus />
            Add transaction
          </button>
        )}

        {isSuperAdmin && (
          <>
            <div className="nav-label">ADMINISTRATION</div>

            <button
              className={page === 'admins' ? 'nav active' : 'nav'}
              onClick={() => setPage('admins')}
            >
              <Users />
              Manage administrators
            </button>

            <button
              className={page === 'audit' ? 'nav active' : 'nav'}
              onClick={() => setPage('audit')}
            >
              <History />
              Audit history
            </button>

            <button
              className={page === 'settings' ? 'nav active' : 'nav'}
              onClick={() => setPage('settings')}
            >
              <Settings />
              Account settings
            </button>
          </>
        )}

        <div className="sidebar-bottom">
          <div className="user-chip">
            <div className="avatar">
              {(user.name || 'A')[0].toUpperCase()}
            </div>

            <div>
              <b>{user.name}</b>
              <small>{roleName(user.role)}</small>
            </div>
          </div>

          <button className="nav" onClick={logout}>
            <LogOut />
            Sign out
          </button>
        </div>
      </aside>

      <main className="main">
        <header>
          <div>
            <span className="eyebrow">
              THE FISHER MINISTRIES
            </span>
            <h1>{pageTitles[page] || 'Finance management'}</h1>
          </div>

          {canManageFinance &&
            !['add', 'settings', 'admins', 'audit'].includes(page) && (
              <button
                className="primary"
                onClick={() => setPage('add')}
              >
                <Plus size={17} />
                Add transaction
              </button>
            )}

          {['dashboard', 'income', 'expenses', 'transactions'].includes(page) && (
            <button className="primary" onClick={downloadPDF}>
              <Download size={17} />
              Export PDF
            </button>
          )}
        </header>

        {error && (
          <div className="error banner">
            {error}
            <button onClick={() => setError('')}>Dismiss</button>
          </div>
        )}

        {success && (
          <div className="success banner">
            {success}
            <button onClick={() => setSuccess('')}>Dismiss</button>
          </div>
        )}

        {page === 'settings' && isSuperAdmin && (
          <div className="settings-layout">
            <section className="panel form-panel">
              <div className="panel-head">
                <div>
                  <h2>Personal information</h2>
                  <p>Update the name displayed in your finance system.</p>
                </div>
                <User />
              </div>

              <form onSubmit={saveProfile}>
                <label>
                  Display name
                  <input
                    required
                    value={profileForm.name}
                    onChange={e =>
                      setProfileForm({
                        ...profileForm,
                        name: e.target.value
                      })
                    }
                    placeholder="Your full name"
                  />
                </label>

                <button className="primary" disabled={busy}>
                  Save profile
                </button>
              </form>
            </section>

            <section className="panel form-panel">
              <div className="panel-head">
                <div>
                  <h2>Change password</h2>
                  <p>
                    Confirm your current password before choosing a new one.
                  </p>
                </div>
                <Lock />
              </div>

              <form onSubmit={changePassword}>
                <label>
                  Current password
                  <input
                    required
                    type="password"
                    autoComplete="current-password"
                    value={profileForm.currentPassword}
                    onChange={e =>
                      setProfileForm({
                        ...profileForm,
                        currentPassword: e.target.value
                      })
                    }
                  />
                </label>

                <label>
                  New password
                  <input
                    required
                    minLength="8"
                    type="password"
                    autoComplete="new-password"
                    value={profileForm.newPassword}
                    onChange={e =>
                      setProfileForm({
                        ...profileForm,
                        newPassword: e.target.value
                      })
                    }
                    placeholder="At least 8 characters"
                  />
                </label>

                <label>
                  Confirm new password
                  <input
                    required
                    minLength="8"
                    type="password"
                    autoComplete="new-password"
                    value={profileForm.confirmPassword}
                    onChange={e =>
                      setProfileForm({
                        ...profileForm,
                        confirmPassword: e.target.value
                      })
                    }
                  />
                </label>

                <button className="primary" disabled={busy}>
                  Change password
                </button>
              </form>
            </section>

            <section className="panel form-panel">
              <div className="panel-head">
                <div>
                  <h2>Change login email</h2>
                  <p>
                    Firebase will send a verification link to the new address.
                  </p>
                </div>
                <Mail />
              </div>

              <div className="current-email">
                <span>Current login email</span>
                <strong>{firebaseAuth.currentUser?.email}</strong>
              </div>

              <form onSubmit={changeEmail}>
                <label>
                  New email address
                  <input
                    required
                    type="email"
                    value={profileForm.newEmail}
                    onChange={e =>
                      setProfileForm({
                        ...profileForm,
                        newEmail: e.target.value
                      })
                    }
                    placeholder="newemail@example.com"
                  />
                </label>

                <label>
                  Current password
                  <input
                    required
                    type="password"
                    autoComplete="current-password"
                    value={profileForm.currentPassword}
                    onChange={e =>
                      setProfileForm({
                        ...profileForm,
                        currentPassword: e.target.value
                      })
                    }
                  />
                </label>

                <button className="primary" disabled={busy}>
                  Send verification email
                </button>
              </form>

              <div className="email-refresh">
                <p>
                  After verifying your new email, return here and refresh
                  your account details.
                </p>

                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={checkEmailChange}
                >
                  <RefreshCw size={16} />
                  Refresh account details
                </button>
              </div>
            </section>

            <section className="panel form-panel">
              <div className="panel-head">
                <div>
                  <h2>Account security</h2>
                  <p>
                    Your account is protected by Firebase Authentication.
                  </p>
                </div>
                <Lock />
              </div>

              <div className="security-information">
                <p>
                  <strong>Account:</strong> {user.name}
                </p>
                <p>
                  <strong>Access level:</strong> {roleName(user.role)}
                </p>
                <p>
                  <strong>Login email:</strong> {firebaseAuth.currentUser?.email}
                </p>
                <p>
                  <strong>Account status:</strong> Active
                </p>
              </div>
            </section>
          </div>
        )}

        {page === 'add' && canManageFinance && (
          <section className="panel form-panel">
            <h2>Record a transaction</h2>

            <form onSubmit={saveEntry}>
              <div className="field-grid">
                <label>
                  Transaction type
                  <select
                    value={entry.type}
                    onChange={e =>
                      setEntry({ ...entry, type: e.target.value })
                    }
                  >
                    <option value="income">Income</option>
                    <option value="expense">Expense</option>
                  </select>
                </label>

                <label>
                  Amount (€)
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={entry.amount}
                    onChange={e =>
                      setEntry({ ...entry, amount: e.target.value })
                    }
                  />
                </label>

                <label>
                  Category
                  <input
                    required
                    value={entry.category}
                    onChange={e =>
                      setEntry({ ...entry, category: e.target.value })
                    }
                    placeholder="e.g. Tithes, Utilities"
                  />
                </label>

                <label>
                  Date
                  <input
                    required
                    type="date"
                    value={entry.date}
                    onChange={e =>
                      setEntry({ ...entry, date: e.target.value })
                    }
                  />
                </label>

                <label className="wide">
                  Description
                  <input
                    value={entry.description}
                    onChange={e =>
                      setEntry({ ...entry, description: e.target.value })
                    }
                    placeholder="Optional details"
                  />
                </label>
              </div>

              <button className="primary" disabled={busy}>
                Save transaction
              </button>
            </form>
          </section>
        )}

        {page === 'dashboard' && (
          <>
            <div className="cards">
              <Metric
                title="Total income"
                value={currency(total.income)}
                icon={<TrendingUp />}
                tone="green"
              />

              <Metric
                title="Total expenses"
                value={currency(total.expenses)}
                icon={<ArrowUpRight />}
                tone="orange"
              />

              <Metric
                title="10% allocation"
                value={currency(total.allocation)}
                icon={<Wallet />}
                tone="blue"
              />

              <Metric
                title="Available balance"
                value={currency(total.balance)}
                icon={<Church />}
                tone="purple"
              />
            </div>

            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Recent transactions</h2>
                  <p>Your latest financial activity</p>
                </div>

                <button
                  className="text-button"
                  onClick={() => setPage('transactions')}
                >
                  View all
                </button>
              </div>

              <TransactionTable
                rows={data.transactions || []}
                remove={remove}
                canDelete={canManageFinance}
              />
            </section>
          </>
        )}

        {['income', 'expenses', 'transactions'].includes(page) && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>
                  {page === 'income'
                    ? 'Income'
                    : page === 'expenses'
                      ? 'Expenses'
                      : 'Transactions'}
                </h2>
                <p>Recorded church financial activity</p>
              </div>
            </div>

            <TransactionTable
              rows={rows}
              remove={remove}
              canDelete={canManageFinance}
            />
          </section>
        )}

        {page === 'admins' && isSuperAdmin && (
          <>
            <section className="panel form-panel">
              <div className="panel-head">
                <div>
                  <h2>Create administrator account</h2>
                  <p>
                    Create an account and assign its access level.
                  </p>
                </div>
                <UserPlus />
              </div>

              <form onSubmit={createAdmin}>
                <div className="field-grid">
                  <label>
                    Full name
                    <input
                      required
                      value={adminForm.name}
                      onChange={e =>
                        setAdminForm({
                          ...adminForm,
                          name: e.target.value
                        })
                      }
                      placeholder="Full name"
                    />
                  </label>

                  <label>
                    Email address
                    <input
                      required
                      type="email"
                      value={adminForm.email}
                      onChange={e =>
                        setAdminForm({
                          ...adminForm,
                          email: e.target.value
                        })
                      }
                      placeholder="name@example.com"
                    />
                  </label>

                  <label>
                    Access role
                    <select
                      value={adminForm.role}
                      onChange={e =>
                        setAdminForm({
                          ...adminForm,
                          role: e.target.value
                        })
                      }
                    >
                      <option value="finance_admin">Finance Admin</option>
                      <option value="viewer">Viewer</option>
                      <option value="super_admin">Super Admin</option>
                    </select>
                  </label>
                </div>

                <button className="primary" disabled={busy}>
                  <UserPlus size={17} />
                  Create account
                </button>
              </form>

              {invitationLink && (
                <div className="invitation-result">
                  <h3>Password setup link</h3>
                  <p>
                    Share this link securely with the new administrator.
                    They can use it to set their password.
                  </p>

                  <input
                    readOnly
                    value={invitationLink}
                    onFocus={e => e.target.select()}
                  />

                  <button
                    className="primary"
                    onClick={() => {
                      navigator.clipboard.writeText(invitationLink);
                      setSuccess('Password setup link copied.');
                    }}
                  >
                    Copy invitation link
                  </button>
                </div>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <div>
                  <h2>Administrator accounts</h2>
                  <p>Manage access to the finance system.</p>
                </div>

                <button
                  className="text-button"
                  onClick={() => loadAdmins().catch(e => setError(e.message))}
                >
                  <RefreshCw size={15} /> Refresh
                </button>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>NAME</th>
                      <th>EMAIL</th>
                      <th>ROLE</th>
                      <th>STATUS</th>
                      <th>CREATED</th>
                      <th>ACTIONS</th>
                    </tr>
                  </thead>

                  <tbody>
                    {admins.map(admin => (
                      <tr key={admin.uid}>
                        <td>{admin.name}</td>
                        <td>{admin.email}</td>

                        <td>
                          <select
                            value={admin.role}
                            disabled={
                              admin.uid === user.uid ||
                              !admin.active
                            }
                            onChange={e =>
                              changeRole(admin.uid, e.target.value)
                            }
                          >
                            <option value="super_admin">Super Admin</option>
                            <option value="finance_admin">Finance Admin</option>
                            <option value="viewer">Viewer</option>
                          </select>
                        </td>

                        <td>
                          <span className={`pill ${admin.active ? 'income' : 'expense'}`}>
                            {admin.active ? 'Active' : 'Suspended'}
                          </span>
                        </td>

                        <td>{dateValue(admin.createdAt)}</td>

                        <td>
                          {admin.uid !== user.uid && (
                            <div className="admin-actions">
                              {admin.active ? (
                                <button
                                  className="text-button"
                                  onClick={() => suspendAdmin(admin)}
                                >
                                  Suspend
                                </button>
                              ) : (
                                <button
                                  className="text-button"
                                  onClick={() => reactivateAdmin(admin)}
                                >
                                  Reactivate
                                </button>
                              )}

                              <button
                                className="delete"
                                onClick={() => deleteAdmin(admin)}
                                aria-label="Permanently delete administrator"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}

                    {!admins.length && (
                      <tr>
                        <td colSpan="6" className="empty">
                          No administrator accounts found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {page === 'audit' && isSuperAdmin && (
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>System activity</h2>
                <p>Administrative and financial activity history.</p>
              </div>

              <button
                className="text-button"
                onClick={() => loadAudit().catch(e => setError(e.message))}
              >
                <RefreshCw size={15} /> Refresh
              </button>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>DATE</th>
                    <th>PERFORMED BY</th>
                    <th>ACTION</th>
                    <th>TARGET</th>
                    <th>DETAILS</th>
                  </tr>
                </thead>

                <tbody>
                  {auditLogs.map(log => (
                    <tr key={log.id}>
                      <td>{dateValue(log.createdAt)}</td>
                      <td>
                        {log.actorName}
                        <small>{log.actorEmail}</small>
                      </td>
                      <td>{log.action.replaceAll('_', ' ')}</td>
                      <td>{log.targetEmail || '—'}</td>
                      <td>{JSON.stringify(log.details || {})}</td>
                    </tr>
                  ))}

                  {!auditLogs.length && (
                    <tr>
                      <td colSpan="5" className="empty">
                        No audit records available yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <footer>
          © {new Date().getFullYear()} The Fisher Ministries · Finance Management
        </footer>
      </main>
    </div>
  );
}

function Metric({ title, value, icon, tone }) {
  return (
    <div className="metric">
      <div className="metric-top">
        <span>{title}</span>
        <span className={`metric-icon ${tone}`}>{icon}</span>
      </div>

      <strong>{value}</strong>
      <small>All recorded transactions</small>
    </div>
  );
}

function TransactionTable({ rows, remove, canDelete }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>DATE</th>
            <th>DESCRIPTION</th>
            <th>CATEGORY</th>
            <th>TYPE</th>
            <th>AMOUNT</th>
            {canDelete && <th></th>}
          </tr>
        </thead>

        <tbody>
          {rows.length ? (
            rows.map(t => (
              <tr key={t.id}>
                <td>{t.date}</td>
                <td>{t.description || '—'}</td>
                <td>{t.category}</td>

                <td>
                  <span className={`pill ${t.type}`}>
                    {t.type}
                  </span>
                </td>

                <td className="amount">
                  {currency(t.amount)}
                </td>

                {canDelete && (
                  <td>
                    <button
                      className="delete"
                      onClick={() => remove(t.id)}
                      aria-label="Delete transaction"
                    >
                      <Trash2 size={16} />
                    </button>
                  </td>
                )}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={canDelete ? 6 : 5} className="empty">
                No transactions have been recorded yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
