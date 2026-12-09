// Stub Firebase khusus build VITE_BACKEND=supabase (alias di vite.config.js):
// SDK Firebase (~850 kB) tidak ikut bundel cutover. Semua jalur Firestore/
// Auth Firebase sudah digerbang flag backend, jadi fungsi di sini hanya
// dipanggil bila ada jalur yang bocor — gagal keras, bukan diam-diam anon.
// Pengecualian Timestamp: impor spreadsheet GAS memakainya juga di mode
// Supabase, jadi perilakunya dipertahankan persis (seconds/nanoseconds).
export class Timestamp {
  constructor(seconds, nanoseconds = 0) {
    this.seconds = seconds
    this.nanoseconds = nanoseconds
  }

  static now() {
    return Timestamp.fromDate(new Date())
  }

  static fromDate(date) {
    const ms = date.getTime()
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6)
  }

  toDate() {
    return new Date(this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6))
  }

  toMillis() {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6)
  }
}

// Dikonstruksi di tingkat modul (firebaseApp.js googleProvider) walau tidak
// pernah dipakai di mode Supabase — kelas kosong cukup.
export class GoogleAuthProvider {}
export class ReCaptchaV3Provider {}

const tidakTersedia = () => {
  throw new Error('Firebase tidak tersedia di build Supabase')
}

export const initializeApp = tidakTersedia
export const initializeAppCheck = tidakTersedia
export const getAuth = tidakTersedia
export const onAuthStateChanged = tidakTersedia
export const signInWithPopup = tidakTersedia
export const signInWithCredential = tidakTersedia
export const signOut = tidakTersedia
export const deleteUser = tidakTersedia
export const reauthenticateWithPopup = tidakTersedia
export const initializeFirestore = tidakTersedia
export const persistentLocalCache = tidakTersedia
export const persistentMultipleTabManager = tidakTersedia
export const terminate = tidakTersedia
export const clearIndexedDbPersistence = tidakTersedia
export const collection = tidakTersedia
export const doc = tidakTersedia
export const query = tidakTersedia
export const where = tidakTersedia
export const orderBy = tidakTersedia
export const limit = tidakTersedia
export const startAfter = tidakTersedia
export const onSnapshot = tidakTersedia
export const getDoc = tidakTersedia
export const getDocFromCache = tidakTersedia
export const getDocFromServer = tidakTersedia
export const getDocs = tidakTersedia
export const getDocsFromCache = tidakTersedia
export const getCountFromServer = tidakTersedia
export const addDoc = tidakTersedia
export const setDoc = tidakTersedia
export const updateDoc = tidakTersedia
export const deleteField = tidakTersedia
export const increment = tidakTersedia
export const serverTimestamp = tidakTersedia
export const runTransaction = tidakTersedia
export const writeBatch = tidakTersedia
