import * as SQLite from 'expo-sqlite';
import { create } from 'zustand';

export type Lang = 'en' | 'si';

const STRINGS = {
  en: {
    'tab.today': 'Today',
    'tab.farm': 'Farm',
    'tab.sell': 'Sell',
    'tab.money': 'Money',
    'tab.more': 'More',
    'login.title': 'Flockora',
    'login.subtitle': 'Your poultry farm. Under control.',
    'login.email': 'Email',
    'login.password': 'Password',
    'login.signIn': 'Sign in',
    'more.title': 'More',
    'more.business': 'Business',
    'more.insights': 'Insights',
    'more.settings': 'Settings',
    'more.parties': 'Buyers & vendors',
    'more.partiesSub': 'Balances, ledgers, statements',
    'more.commissions': 'Commission agents',
    'more.commissionsSub': 'Brokers, rates, payouts & ledgers',
    'more.inventory': 'Inventory',
    'more.inventorySub': 'Feed, eggs, dressed chicken, supplies',
    'more.workers': 'Workers',
    'more.workersSub': 'Pay and farm/home split',
    'more.reports': 'Reports',
    'more.reportsSub': 'Profit, cash flow, batches, household',
    'more.predictions': 'Forecasts & trends',
    'more.predictionsSub': 'Projections from historical data',
    'more.reminders': 'Reminders',
    'more.remindersSub': 'Maturity, low stock, cheques',
    'more.profile': 'User profile',
    'more.profileSub': 'Name, phone, password',
    'more.manage': 'Manage',
    'more.manageSub': 'Users, accounts, recurring, corrections',
    'more.rules': 'Business rules',
    'more.rulesSub': 'Confirm pricing and costing rules',
    'more.sync': 'Sync status',
    'more.syncSub': 'Entries waiting to upload',
    'more.language': 'Language',
    'more.preferences': 'Preferences',
    'more.appearance': 'Appearance',
    'more.themeSystem': 'System',
    'more.themeLight': 'Light',
    'more.themeDark': 'Dark',
    'more.signOut': 'Sign out',
    'more.signOutConfirm': 'Sign out?',
    'more.signOutBody': 'Unsynced entries stay on this phone.',
    'common.cancel': 'Cancel',
    'common.save': 'Save',
    'rules.title': 'Business rules',
    'rules.markAll': 'Mark all read',
    'reminders.title': 'Reminders',
    'reminders.empty': 'No reminders yet. They are created every morning from your reminder rules.',
  },
  si: {
    'tab.today': 'අද',
    'tab.farm': 'ගොවිපළ',
    'tab.sell': 'විකුණන්න',
    'tab.money': 'මුදල්',
    'tab.more': 'තවත්',
    'login.title': 'Flockora',
    'login.subtitle': 'ඔබේ කුකුළු ගොවිපළ. පාලනය යටතේ.',
    'login.email': 'විද්‍යුත් තැපෑල',
    'login.password': 'මුරපදය',
    'login.signIn': 'පිවිසෙන්න',
    'more.title': 'තවත්',
    'more.business': 'ව්‍යාපාරය',
    'more.insights': 'විස්තර',
    'more.settings': 'සැකසුම්',
    'more.parties': 'ගැනුම්කරුවන් සහ සැපයුම්කරුවන්',
    'more.partiesSub': 'ශේෂයන්, ලෙජර, ප්‍රකාශන',
    'more.commissions': 'කොමිස් නියෝජිතයින්',
    'more.commissionsSub': 'තැරැව්කරුවන්, ගාස්තු සහ ගෙවීම්',
    'more.inventory': 'තොග',
    'more.inventorySub': 'ආහාර, බිත්තර, මස්, සැපයුම්',
    'more.workers': 'සේවකයින්',
    'more.workersSub': 'වැටුප් සහ ගොවිපළ/නිවස බෙදීම',
    'more.reports': 'වාර්තා',
    'more.reportsSub': 'ලාභය, මුදල් ප්‍රවාහය, කණ්ඩායම්',
    'more.predictions': 'පුරෝකථන සහ ප්‍රවණතා',
    'more.predictionsSub': 'පසුගිය දත්ත මත ඇස්තමේන්තු',
    'more.reminders': 'මතක් කිරීම්',
    'more.remindersSub': 'වැඩිවීම, අඩු තොග, චෙක්පත්',
    'more.profile': 'පරිශීලක පැතිකඩ',
    'more.profileSub': 'නම, දුරකථන, මුරපදය',
    'more.manage': 'කළමනාකරණය',
    'more.manageSub': 'පරිශීලකයින්, ගිණුම්, නිවැරදි කිරීම්',
    'more.rules': 'ව්‍යාපාර නීති',
    'more.rulesSub': 'මිල ගණන් සහ පිරිවැය නීති තහවුරු කරන්න',
    'more.sync': 'සමමුහුර්ත තත්ත්වය',
    'more.syncSub': 'උඩුගත කිරීමට බලා සිටින සටහන්',
    'more.language': 'භාෂාව (Language)',
    'more.preferences': 'මනාපයන්',
    'more.appearance': 'පෙනුම',
    'more.themeSystem': 'පද්ධතිය',
    'more.themeLight': 'ආලෝකය',
    'more.themeDark': 'අඳුරු',
    'more.signOut': 'පිටවන්න',
    'more.signOutConfirm': 'පිටවීමට අවශ්‍යද?',
    'more.signOutBody': 'සමමුහුර්ත නොවූ සටහන් මෙම දුරකථනයේ පවතී.',
    'common.cancel': 'අවලංගු කරන්න',
    'common.save': 'සුරකින්න',
    'rules.title': 'ව්‍යාපාර නීති',
    'rules.markAll': 'සියල්ල කියවූ ලෙස ලකුණු කරන්න',
    'reminders.title': 'මතක් කිරීම්',
    'reminders.empty': 'තවම මතක් කිරීම් නොමැත. සෑම උදෑසනකම නීති අනුව නිර්මාණය වේ.',
  },
} as const;

export type I18nKey = keyof typeof STRINGS.en;

const prefsDb = SQLite.openDatabaseSync('farm-cache.db');
prefsDb.execSync(`CREATE TABLE IF NOT EXISTS prefs (k TEXT PRIMARY KEY, v TEXT NOT NULL)`);

function loadLang(): Lang {
  try {
    const r = prefsDb.getFirstSync<{ v: string }>('SELECT v FROM prefs WHERE k = ?', 'lang');
    return r?.v === 'si' ? 'si' : 'en';
  } catch {
    return 'en';
  }
}

export const useLang = create<{ lang: Lang; setLang: (l: Lang) => void }>((set) => ({
  lang: loadLang(),
  setLang(lang) {
    try {
      prefsDb.runSync('INSERT INTO prefs (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', 'lang', lang);
    } catch {
      // ignore
    }
    set({ lang });
  },
}));

export function useT() {
  const lang = useLang((s) => s.lang);
  return (key: I18nKey) => STRINGS[lang][key] ?? STRINGS.en[key];
}
