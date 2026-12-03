// =====================================================================
//  common.js：所有頁面共用（登入檢查、上方選單、讀寫資料的小工具）
// =====================================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, doc, addDoc, setDoc, getDoc, getDocs, updateDoc, deleteDoc,
  query, where, writeBatch, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, TEACHER_EMAILS } from "./firebase-config.js";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = "zh-TW";
export const db = getFirestore(app);
export { collection, doc, addDoc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, query, where, writeBatch, serverTimestamp };

export const DEFAULT_SETTINGS = {
  groupCount: 10, orderQty: 10000, dueDate: "2026-12-31",
  simDate: new Date().toISOString().slice(0, 10), leadBuy: 7, leadMake: 2,
  practice: { round: "", open: false, publish: false, qty: 500, due: "2026-12-31", groups: {} }
};

/** 某一組的正式訂單（老師可以替個別組別指定不同數量、交期） */
export function orderOf(settings, gid) {
  const o = (settings.orders || {})[gid] || {};
  return { qty: Number(o.qty || settings.orderQty), due: o.due || settings.dueDate, custom: !!(o.qty || o.due) };
}

/** 某一組的練習設定（老師可以替個別組別指定不同的需求） */
export function practiceOf(settings, gid) {
  const p = { ...DEFAULT_SETTINGS.practice, ...(settings.practice || {}) };
  const o = (p.groups || {})[gid] || {};
  return { ...p, qty: Number(o.qty || p.qty), due: o.due || p.due };
}

export let currentUser = null;
export let currentProfile = null;
export let isTeacher = false;

// ---------------- 小工具 ----------------
export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
export function showMsg(id, text, type) {
  const el = document.getElementById(id);
  el.textContent = text;
  el.className = "msg " + type;
}
export function fmtNum(n) {
  const v = Number(n || 0);
  return Number.isInteger(v) ? v.toLocaleString("zh-TW") : v.toLocaleString("zh-TW", { maximumFractionDigits: 4 });
}
export function fmtTime(ts) {
  if (!ts || !ts.toDate) return "";
  const d = ts.toDate();
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
export function groupIds(n) {
  return Array.from({ length: n }, (_, i) => "g" + String(i + 1).padStart(2, "0"));
}
export function groupLabel(gid) {
  return gid ? `第 ${parseInt(gid.slice(1), 10)} 組` : "";
}
export function errorText(err) {
  const map = {
    "auth/popup-blocked": "瀏覽器擋住了 Google 登入視窗，請允許彈出式視窗後再試",
    "auth/popup-closed-by-user": "Google 登入視窗被關閉了",
    "auth/cancelled-popup-request": "Google 登入視窗被關閉了",
    "auth/unauthorized-domain": "這個網址尚未加入 Firebase「已授權網域」",
    "auth/operation-not-allowed": "Firebase 尚未啟用這種登入方式（Google 或 電子郵件/密碼）",
    "auth/operation-not-supported-in-this-environment": "請用網址（例如 GitHub Pages）開啟系統，不能直接雙擊開檔",
    "auth/network-request-failed": "網路連線失敗",
    "auth/invalid-email": "Email 格式不正確",
    "auth/email-already-in-use": "這個 Email 已經註冊過，請直接登入（或用「忘記密碼」）",
    "auth/weak-password": "密碼太短，至少 6 碼",
    "auth/invalid-credential": "Email 或密碼錯誤。如果這個 Email 之前是用 Google 登入，請改按上面的「使用 Google 帳號登入」",
    "auth/wrong-password": "Email 或密碼錯誤",
    "auth/user-not-found": "Email 或密碼錯誤",
    "auth/too-many-requests": "嘗試太多次，請稍等幾分鐘再試",
    "auth/account-exists-with-different-credential": "這個 Email 已用其他方式登入過，請改用原本的方式",
    "permission-denied": "沒有權限：請確認已選組別，且 Firestore 規則已發布"
  };
  return map[err.code] || ("發生錯誤：" + (err.code || err.message));
}
/** 下載 CSV（Excel 可直接開啟） */
export function downloadCsv(filename, head, rows) {
  const csv = [head, ...rows].map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = filename;
  a.click();
}

// ---------------- 資料讀取 ----------------
export async function getSettings() {
  const snap = await getDoc(doc(db, "settings", "app"));
  return { ...DEFAULT_SETTINGS, ...(snap.exists() ? snap.data() : {}) };
}
/** 讀一組的全部資料：組別資料、料件主檔、BOM */
export async function loadGroup(gid) {
  const [g, items, bom] = await Promise.all([
    getDoc(doc(db, "groups", gid)),
    getDocs(collection(db, "groups", gid, "items")),
    getDocs(collection(db, "groups", gid, "bom"))
  ]);
  return {
    group: g.exists() ? g.data() : {},
    items: items.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.code.localeCompare(b.code)),
    bom: bom.docs.map(d => ({ id: d.id, ...d.data() }))
  };
}

// ---------------- 頁面守門員 ----------------
//   teacherOnly：只有老師能進
//   needGroup：要有組別（學生自己的組；老師用網址 ?g=g03 指定）
export function requirePage({ teacherOnly = false, needGroup = true } = {}) {
  if (firebaseConfig.apiKey.startsWith("請貼上")) {
    document.body.classList.remove("loading");
    document.body.insertAdjacentHTML("afterbegin",
      '<div class="config-warning">⚠ 尚未貼上 Firebase 設定：請打開 firebase-config.js 貼上新專案的 firebaseConfig。</div>');
    return new Promise(() => {});
  }
  return new Promise(resolve => {
    const stop = onAuthStateChanged(auth, async (user) => {
      stop();
      if (!user || !user.emailVerified) { location.href = "index.html"; return; }
      currentUser = user;
      isTeacher = TEACHER_EMAILS.map(e => e.toLowerCase().trim()).includes((user.email || "").toLowerCase());
      try {
        const snap = await getDoc(doc(db, "users", user.uid));
        currentProfile = snap.exists() ? snap.data() : null;
      } catch (err) {
        fail(errorText(err)); return;
      }
      if (teacherOnly && !isTeacher) { location.href = "group.html"; return; }
      let gid = null;
      if (isTeacher) gid = new URLSearchParams(location.search).get("g");
      else gid = currentProfile && currentProfile.group;
      if (needGroup && !gid) { location.href = isTeacher ? "teacher.html" : "join.html"; return; }
      renderHeader(gid);
      document.body.classList.remove("loading");
      resolve({ user, profile: currentProfile, isTeacher, gid });
    });
  });
}
function fail(text) {
  document.body.classList.remove("loading");
  document.querySelector("main").innerHTML = `<div class="card"><p class="msg err">${esc(text)}</p></div>`;
}

export function logout() {
  signOut(auth).then(() => { location.href = "index.html"; });
}

function renderHeader(gid) {
  const header = document.getElementById("appHeader");
  if (!header) return;
  const here = location.pathname.split("/").pop() || "index.html";
  const q = isTeacher && gid ? "?g=" + gid : "";
  const pages = [
    ["group.html", "組別資料"], ["bom.html", "料件與 BOM"], ["lrp.html", "批次需求計劃"], ["practice.html", "練習"]
  ];
  let links = "";
  if (isTeacher) links += `<a href="teacher.html" class="${here === "teacher.html" ? "active" : ""}">老師後台</a>`;
  if (gid) links += pages.map(([f, l]) => `<a href="${f}${q}" class="${f === here ? "active" : ""}">${l}</a>`).join("");
  const who = isTeacher ? "老師" : groupLabel(currentProfile && currentProfile.group);
  header.innerHTML = `
    ${isTeacher && gid ? `<div class="teacher-banner">老師檢視中：${groupLabel(gid)}（可直接修改）</div>` : ""}
    <div class="bar">
      <h1>BOM 與批次需求計劃實驗室</h1>
      <span class="who">${esc(currentUser.displayName || currentUser.email)} <span class="badge">${esc(who)}</span></span>
      <button id="btnLogout" class="secondary">登出</button>
    </div>
    <nav>${links}</nav>`;
  document.getElementById("btnLogout").onclick = logout;
}
