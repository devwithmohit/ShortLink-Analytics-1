export interface User {
  id: string;
  email: string;
  name: string;
  role: 'user' | 'admin';
  isBlocked: boolean;
  isVerified: boolean;
  createdAt: string;
}

export interface Url {
  id: string;
  userId: string | null;
  originalUrl: string;
  shortCode: string;
  customAlias?: string;
  expiresAt?: string;
  passwordHash?: string;
  isEnabled: boolean;
  isDeleted: boolean;
  clicksCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClickAnalytics {
  id: string;
  urlId: string;
  shortCode: string;
  timestamp: string;
  ip: string;
  userAgent: string;
  country: string;
  city: string;
  referrer: string;
  browser: string;
  device: string;
  os: string;
  isUnique: boolean;
}

export interface ApiKey {
  id: string;
  userId: string;
  key: string;
  name: string;
  usageCount: number;
  createdAt: string;
  lastUsedAt?: string;
}

export interface SystemLog {
  id: string;
  level: 'info' | 'warn' | 'error' | 'auth' | 'api' | 'admin';
  message: string;
  timestamp: string;
  metadata?: any;
}

export interface DashboardStats {
  totalUrls: number;
  activeUrls: number;
  expiredUrls: number;
  totalClicks: number;
  topUrls: Url[];
  recentClicks: ClickAnalytics[];
  clickActivityTimeline: { date: string; clicks: number }[];
}

export interface SystemMetrics {
  totalSystemUsers: number;
  totalSystemUrls: number;
  totalSystemClicks: number;
  totalSystemApiKeys: number;
  pendingQueueJobs?: number;
}
