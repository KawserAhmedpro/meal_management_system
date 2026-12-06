import { Category, SystemSettings } from '../types';

const getDynamicCurrentYearMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'cat-1', name: 'Market', isDefault: true },
  { id: 'cat-2', name: 'Vegetables', isDefault: true },
  { id: 'cat-3', name: 'Rice', isDefault: true },
  { id: 'cat-4', name: 'Fish', isDefault: true },
  { id: 'cat-5', name: 'Meat', isDefault: true },
  { id: 'cat-6', name: 'Grocery', isDefault: true },
  { id: 'cat-7', name: 'Gas', isDefault: true },
  { id: 'cat-8', name: 'Other', isDefault: true },
];

export const DEFAULT_SETTINGS: SystemSettings = {
  id: 'app_settings',
  managerName: 'Mess Manager',
  managerContact: '01792468805',
  announcement: '',
  announcementUpdatedAt: null,
  messName: 'Omar Ekushe Hall Mess',
  institutionName: 'Mymensingh Engineering College',
  hallName: 'Omar Ekushe Hall',
  currency: 'BDT',
  currencySymbol: '৳',
  managerFeePerMeal: 5,
  theme: 'light',
  dateFormat: 'yyyy-MM-dd',
  pinLockEnabled: false,
  pinCode: '',
  selectedMonth: getDynamicCurrentYearMonth(),
  lastBackupDate: null,
  reminderDays: 7,
};
