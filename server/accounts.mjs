import { createHash } from 'node:crypto';
export const digest=value=>createHash('sha256').update(value).digest('hex');
export const normalizeEmail=email=>String(email||'').trim().toLowerCase();
export const validEmail=email=>email.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email);
export const validToken=value=>/^[A-Za-z0-9_.-]{20,4096}$/.test(value||'');
