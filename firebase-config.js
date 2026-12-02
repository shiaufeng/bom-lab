// =====================================================================
//  設定檔：只有這個檔案需要修改
// =====================================================================

// 1. 換成「新的 Firebase 專案」的 firebaseConfig（只換大括號裡面，export 不能刪）
export const firebaseConfig = {
  apiKey: "AIzaSyAJStEo2HEaNpuyUbIFzTA0414Zi4Ge0ak",
  authDomain: "bom-lab-5c402.firebaseapp.com",
  projectId: "bom-lab-5c402",
  storageBucket: "bom-lab-5c402.firebasestorage.app",
  messagingSenderId: "162158213085",
  appId: "1:162158213085:web:5371b27c0c5edc8515a834",
  measurementId: "G-5TTDRH42GP"
};

// 2. 老師的 Google 帳號（可以放多個，用逗號隔開）
//    同樣的 email 也要寫進 firestore-rules.txt，兩邊要一致
export const TEACHER_EMAILS = ["shiaufeng68@gmail.com"];
