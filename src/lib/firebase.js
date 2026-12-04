/**
 * Firebase 연결 — 다른 파일은 SDK를 직접 부르지 않고 여기서 꺼내 쓴다.
 * 설정값은 public/config.js 의 window.MAEUM_CONFIG 에서 읽는다(비밀 아님, 보안은 database.rules.json이 지킴).
 */
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithCustomToken, signOut, onAuthStateChanged } from 'firebase/auth';
import { getDatabase, ref, get, set, update, remove, push, child } from 'firebase/database';

const CFG = window.MAEUM_CONFIG || {};
export const CONFIG_OK = !!(CFG.firebase && CFG.firebase.apiKey && CFG.firebase.databaseURL && CFG.gasUrl);

const app = CONFIG_OK ? initializeApp(CFG.firebase) : null;
export const auth = app ? getAuth(app) : null;
export const db = app ? getDatabase(app) : null;
export const GAS_URL = CFG.gasUrl || '';

export const r = (path) => ref(db, path);
export const fbGet = (path) => get(r(path)).then((s) => s.val());
export const fbSet = (path, v) => set(r(path), v);
export const fbUpdate = (path, v) => update(r(path), v);
export const fbRemove = (path) => remove(r(path));
export const newKey = (path) => push(child(r('/'), path)).key;

export const login = (token) => signInWithCustomToken(auth, token);
export const logout = () => (auth ? signOut(auth) : Promise.resolve());
export function watchAuth(cb) { return auth ? onAuthStateChanged(auth, cb) : (cb(null), () => {}); }

/** 로그인한 사람 정보: {role:'student'|'teacher', y, sid} */
export async function whoAmI() {
  const u = auth && auth.currentUser;
  if (!u) return null;
  const t = await u.getIdTokenResult();
  return { uid: u.uid, role: t.claims.role, y: t.claims.y || null, sid: t.claims.sid || null };
}
export async function idToken() {
  const u = auth && auth.currentUser;
  return u ? u.getIdToken() : '';
}
