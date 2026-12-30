
import express from 'express';
import cors from 'cors';
import 'dotenv/config';
import { auth, db, FieldValue } from './firebase.js';

const app = express();

app.use(cors({
  origin: process.env.CLIENT_ORIGIN?.split(',') || 'http://localhost:5173',
  credentials: true
}));

app.use(express.json({ limit: '1mb' }));

const asyncRoute = fn => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

const money = n => Number(n || 0);
const ROLES = ['super_admin', 'finance_admin', 'viewer'];

function normalizeRole(role) {
  return role === 'admin' ? 'super_admin' : role;
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    const role = normalizeRole(req.profile?.role);

    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        message: 'You do not have permission to perform this action.'
      });
    }

    next();
  };
}

async function writeAudit({
  actor,
  action,
  targetUid = null,
  targetEmail = null,
  details = {}
}) {
  await db.collection('audit_logs').add({
    actorUid: actor.uid,
    actorName: actor.name || actor.email || 'Unknown user',
    actorEmail: actor.email || '',
    action,
    targetUid,
    targetEmail,
    details,
    createdAt: FieldValue.serverTimestamp()
  });
}

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';

    if (!header.startsWith('Bearer ')) {
      return res.status(401).json({
        message: 'Authentication required.'
      });
    }

    req.user = await auth.verifyIdToken(header.slice(7));

    const profileDoc = await db.collection('users')
      .doc(req.user.uid)
      .get();

    if (!profileDoc.exists || profileDoc.data().active === false) {
      return res.status(403).json({
        message: 'User account is not active.'
      });
    }

    req.profile = profileDoc.data();
    next();
  } catch {
    res.status(401).json({
      message: 'Your session is invalid. Please sign in again.'
    });
  }
}

async function countSuperAdmins() {
  const snapshot = await db.collection('users')
    .where('active', '==', true)
    .get();

  return snapshot.docs.filter(doc =>
    ['super_admin', 'admin'].includes(doc.data().role)
  ).length;
}

// HEALTH

app.get('/api/health', asyncRoute(async (_req, res) => {
  await db.collection('_health').doc('check').get();

  res.json({
    status: 'ok',
    database: 'firebase-connected'
  });
}));

// INITIAL ADMINISTRATOR SETUP

app.get('/api/auth/status', asyncRoute(async (_req, res) => {
  const snapshot = await db.collection('users').limit(1).get();

  res.json({
    setupRequired: snapshot.empty
  });
}));

app.post('/api/auth/setup', asyncRoute(async (req, res) => {
  const { name, email, password } = req.body;

  if (
    !name?.trim() ||
    !email?.trim() ||
    !password ||
    password.length < 8
  ) {
    return res.status(400).json({
      message: 'Enter your name, email and a password of at least 8 characters.'
    });
  }

  const existing = await db.collection('users').limit(1).get();

  if (!existing.empty) {
    return res.status(409).json({
      message: 'Administrator setup has already been completed. Please sign in.'
    });
  }

  const user = await auth.createUser({
    displayName: name.trim(),
    email: email.trim().toLowerCase(),
    password
  });

  try {
    await db.collection('users').doc(user.uid).set({
      uid: user.uid,
      name: name.trim(),
      email: user.email,
      role: 'super_admin',
      active: true,
      createdAt: FieldValue.serverTimestamp()
    });

    const customToken = await auth.createCustomToken(user.uid);

    res.status(201).json({
      customToken,
      user: {
        uid: user.uid,
        name: name.trim(),
        email: user.email,
        role: 'super_admin'
      }
    });
  } catch (error) {
    await auth.deleteUser(user.uid).catch(() => {});
    throw error;
  }
}));

// CURRENT USER PROFILE

app.get('/api/auth/me', requireAuth, asyncRoute(async (req, res) => {
  const profileRef = db.collection('users').doc(req.user.uid);
  const updates = {};

  // Synchronise email only after Firebase has verified it.
  if (
    req.user.email &&
    req.user.email_verified &&
    req.user.email !== req.profile.email
  ) {
    updates.email = req.user.email;
  }

  if (
    req.user.name &&
    req.user.name !== req.profile.name
  ) {
    updates.name = req.user.name;
  }

  if (Object.keys(updates).length) {
    updates.updatedAt = FieldValue.serverTimestamp();

    await profileRef.update(updates);

    await writeAudit({
      actor: {
        ...req.profile,
        uid: req.user.uid
      },
      action: 'profile_details_synchronised',
      targetUid: req.user.uid,
      targetEmail: req.user.email,
      details: updates
    });

    req.profile = { ...req.profile, ...updates };
  }

  res.json({
    user: {
      uid: req.user.uid,
      ...req.profile,
      role: normalizeRole(req.profile.role)
    }
  });
}));

// UPDATE SUPER ADMIN DISPLAY NAME

app.patch(
  '/api/auth/profile',
  requireAuth,
  requireRole('super_admin'),
  asyncRoute(async (req, res) => {
    const { name } = req.body;

    if (!name?.trim()) {
      return res.status(400).json({
        message: 'Please enter a valid display name.'
      });
    }

    const cleanName = name.trim();

    await auth.updateUser(req.user.uid, {
      displayName: cleanName
    });

    await db.collection('users').doc(req.user.uid).update({
      name: cleanName,
      updatedAt: FieldValue.serverTimestamp()
    });

    await writeAudit({
      actor: req.profile,
      action: 'super_admin_profile_updated',
      targetUid: req.user.uid,
      targetEmail: req.profile.email,
      details: {
        updatedName: cleanName
      }
    });

    res.json({
      message: 'Your profile has been updated.',
      name: cleanName
    });
  })
);

// DASHBOARD

app.get('/api/dashboard', requireAuth, asyncRoute(async (_req, res) => {
  const snapshot = await db.collection('transactions')
    .orderBy('date', 'desc')
    .limit(500)
    .get();

  const rows = snapshot.docs.map(doc => ({
    id: doc.id,
    ...doc.data()
  }));

  const income = rows
    .filter(item => item.type === 'income')
    .reduce((sum, item) => sum + money(item.amount), 0);

  const expenses = rows
    .filter(item => item.type === 'expense')
    .reduce((sum, item) => sum + money(item.amount), 0);

  res.json({
    totals: {
      income,
      expenses,
      allocation: income * 0.1,
      balance: income - expenses - income * 0.1
    },
    transactions: rows.slice(0, 10)
  });
}));

// TRANSACTIONS

app.get('/api/transactions', requireAuth, asyncRoute(async (req, res) => {
  let query = db.collection('transactions')
    .orderBy('date', 'desc')
    .limit(500);

  if (req.query.type === 'income' || req.query.type === 'expense') {
    query = db.collection('transactions')
      .where('type', '==', req.query.type)
      .orderBy('date', 'desc')
      .limit(500);
  }

  const snapshot = await query.get();

  res.json({
    transactions: snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }))
  });
}));

app.post(
  '/api/transactions',
  requireAuth,
  requireRole('super_admin', 'finance_admin'),
  asyncRoute(async (req, res) => {
    const {
      type,
      amount,
      category,
      description = '',
      date
    } = req.body;

    const value = Number(amount);

    if (
      !['income', 'expense'].includes(type) ||
      !Number.isFinite(value) ||
      value <= 0 ||
      !category ||
      !date
    ) {
      return res.status(400).json({
        message: 'Provide a valid type, positive amount, category and date.'
      });
    }

    const transaction = {
      type,
      amount: value,
      category: String(category).trim(),
      description: String(description).trim(),
      date,
      createdBy: req.user.uid,
      createdAt: FieldValue.serverTimestamp()
    };

    const doc = await db.collection('transactions').add(transaction);

    await writeAudit({
      actor: req.profile,
      action: 'transaction_created',
      details: {
        transactionId: doc.id,
        type,
        amount: value,
        category: transaction.category
      }
    });

    res.status(201).json({
      transaction: {
        id: doc.id,
        ...transaction
      }
    });
  })
);

app.delete(
  '/api/transactions/:id',
  requireAuth,
  requireRole('super_admin', 'finance_admin'),
  asyncRoute(async (req, res) => {
    const ref = db.collection('transactions').doc(req.params.id);
    const doc = await ref.get();

    if (!doc.exists) {
      return res.status(404).json({
        message: 'Transaction not found.'
      });
    }

    const transaction = doc.data();

    await ref.delete();

    await writeAudit({
      actor: req.profile,
      action: 'transaction_deleted',
      details: {
        transactionId: req.params.id,
        type: transaction.type,
        amount: transaction.amount
      }
    });

    res.json({
      message: 'Transaction deleted.'
    });
  })
);

// ADMINISTRATOR MANAGEMENT

app.get(
  '/api/admins',
  requireAuth,
  requireRole('super_admin'),
  asyncRoute(async (_req, res) => {
    const snapshot = await db.collection('users').get();

    const admins = snapshot.docs.map(doc => {
      const data = doc.data();

      return {
        uid: doc.id,
        name: data.name || '',
        email: data.email || '',
        role: normalizeRole(data.role),
        active: data.active !== false,
        createdAt: data.createdAt || null
      };
    });

    res.json({ admins });
  })
);

app.post(
  '/api/admins',
  requireAuth,
  requireRole('super_admin'),
  asyncRoute(async (req, res) => {
    const { name, email, role } = req.body;
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (!name?.trim() || !cleanEmail || !ROLES.includes(role)) {
      return res.status(400).json({
        message: 'Provide a name, valid email and valid role.'
      });
    }

    if (cleanEmail === String(req.profile.email || '').toLowerCase()) {
      return res.status(400).json({
        message: 'This email belongs to your current account.'
      });
    }

    const user = await auth.createUser({
      displayName: name.trim(),
      email: cleanEmail,
      emailVerified: false,
      disabled: false
    });

    try {
      await db.collection('users').doc(user.uid).set({
        uid: user.uid,
        name: name.trim(),
        email: user.email,
        role,
        active: true,
        createdBy: req.user.uid,
        createdAt: FieldValue.serverTimestamp()
      });

      const passwordSetupLink = await auth.generatePasswordResetLink(
        user.email
      );

      await writeAudit({
        actor: req.profile,
        action: 'admin_created',
        targetUid: user.uid,
        targetEmail: user.email,
        details: { role }
      });

      res.status(201).json({
        message: 'Account created. Share the password setup link with the new user.',
        admin: {
          uid: user.uid,
          name: name.trim(),
          email: user.email,
          role,
          active: true
        },
        passwordSetupLink
      });
    } catch (error) {
      await db.collection('users').doc(user.uid).delete().catch(() => {});
      await auth.deleteUser(user.uid).catch(() => {});
      throw error;
    }
  })
);

app.patch(
  '/api/admins/:uid/role',
  requireAuth,
  requireRole('super_admin'),
  asyncRoute(async (req, res) => {
    const { role } = req.body;
    const targetUid = req.params.uid;

    if (!ROLES.includes(role)) {
      return res.status(400).json({
        message: 'Invalid administrator role.'
      });
    }

    if (targetUid === req.user.uid && role !== 'super_admin') {
      return res.status(400).json({
        message: 'You cannot remove your own Super Admin role.'
      });
    }

    const ref = db.collection('users').doc(targetUid);
    const doc = await ref.get();

    if (!doc.exists) {
      return res.status(404).json({
        message: 'Administrator not found.'
      });
    }

    const oldRole = normalizeRole(doc.data().role);

    if (
      oldRole === 'super_admin' &&
      role !== 'super_admin' &&
      await countSuperAdmins() <= 1
    ) {
      return res.status(400).json({
        message: 'You cannot remove the last active Super Admin.'
      });
    }

    await ref.update({
      role,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: req.user.uid
    });

    await writeAudit({
      actor: req.profile,
      action: 'admin_role_changed',
      targetUid,
      targetEmail: doc.data().email,
      details: { oldRole, newRole: role }
    });

    res.json({
      message: 'Administrator role updated.'
    });
  })
);

app.patch(
  '/api/admins/:uid/suspend',
  requireAuth,
  requireRole('super_admin'),
  asyncRoute(async (req, res) => {
    const targetUid = req.params.uid;

    if (targetUid === req.user.uid) {
      return res.status(400).json({
        message: 'You cannot suspend your own account.'
      });
    }

    const ref = db.collection('users').doc(targetUid);
    const doc = await ref.get();

    if (!doc.exists) {
      return res.status(404).json({
        message: 'Administrator not found.'
      });
    }

    if (
      normalizeRole(doc.data().role) === 'super_admin' &&
      doc.data().active !== false &&
      await countSuperAdmins() <= 1
    ) {
      return res.status(400).json({
        message: 'You cannot suspend the last active Super Admin.'
      });
    }

    await auth.updateUser(targetUid, { disabled: true });
    await auth.revokeRefreshTokens(targetUid);

    await ref.update({
      active: false,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: req.user.uid
    });

    await writeAudit({
      actor: req.profile,
      action: 'admin_suspended',
      targetUid,
      targetEmail: doc.data().email
    });

    res.json({
      message: 'Administrator suspended.'
    });
  })
);

app.patch(
  '/api/admins/:uid/reactivate',
  requireAuth,
  requireRole('super_admin'),
  asyncRoute(async (req, res) => {
    const targetUid = req.params.uid;
    const ref = db.collection('users').doc(targetUid);
    const doc = await ref.get();

    if (!doc.exists) {
      return res.status(404).json({
        message: 'Administrator not found.'
      });
    }

    await auth.updateUser(targetUid, { disabled: false });

    await ref.update({
      active: true,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: req.user.uid
    });

    await writeAudit({
      actor: req.profile,
      action: 'admin_reactivated',
      targetUid,
      targetEmail: doc.data().email
    });

    res.json({
      message: 'Administrator reactivated.'
    });
  })
);

app.delete(
  '/api/admins/:uid',
  requireAuth,
  requireRole('super_admin'),
  asyncRoute(async (req, res) => {
    const targetUid = req.params.uid;

    if (targetUid === req.user.uid) {
      return res.status(400).json({
        message: 'You cannot delete your own account.'
      });
    }

    const ref = db.collection('users').doc(targetUid);
    const doc = await ref.get();

    if (!doc.exists) {
      return res.status(404).json({
        message: 'Administrator not found.'
      });
    }

    const target = doc.data();

    if (
      normalizeRole(target.role) === 'super_admin' &&
      target.active !== false &&
      await countSuperAdmins() <= 1
    ) {
      return res.status(400).json({
        message: 'You cannot delete the last active Super Admin.'
      });
    }

    await writeAudit({
      actor: req.profile,
      action: 'admin_permanently_deleted',
      targetUid,
      targetEmail: target.email,
      details: {
        previousRole: normalizeRole(target.role)
      }
    });

    await auth.deleteUser(targetUid);
    await ref.delete();

    res.json({
      message: 'Administrator permanently deleted.'
    });
  })
);

// AUDIT HISTORY

app.get(
  '/api/audit-logs',
  requireAuth,
  requireRole('super_admin'),
  asyncRoute(async (req, res) => {
    const requestedLimit = Number(req.query.limit || 100);
    const limit = Math.min(Math.max(requestedLimit, 1), 300);

    const snapshot = await db.collection('audit_logs')
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get();

    res.json({
      logs: snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }))
    });
  })
);

// ERROR HANDLER

app.use((err, _req, res, _next) => {
  console.error('API error:', err);

  if (err.code === 'auth/email-already-exists') {
    return res.status(409).json({
      message: 'An account with this email already exists.'
    });
  }

  if (err.code === 'auth/invalid-email') {
    return res.status(400).json({
      message: 'The email address is invalid.'
    });
  }

  res.status(500).json({
    message: 'An unexpected server error occurred.'
  });
});

const port = Number(process.env.PORT || 5000);

app.listen(port, () => {
  console.log(`Firebase + Express API listening on ${port}`);
});
