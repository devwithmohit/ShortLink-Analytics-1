import mongoose, { Schema, Document } from 'mongoose';
import bcrypt from 'bcryptjs';

// Disable mongoose query buffering globally to fail fast when disconnected
mongoose.set('bufferCommands', false);

// MongoDB Connection Setup
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/shortlink';

export async function connectDatabase() {
  const mongoUri = process.env.MONGODB_URI?.trim();
  if (!mongoUri) {
    console.warn('[Database] MONGODB_URI not set. Operating in in-memory database fallback mode.');
    await seedDatabase();
    return;
  }

  try {
    if (mongoose.connection.readyState >= 1) return;
    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 2000 // fail fast after 2s
    });
    console.log('[Database] MongoDB Atlas connected successfully.');
  } catch (err) {
    console.warn('[Database] Failed to connect to MongoDB Atlas. Operating in fallback mode:', (err as Error).message);
  } finally {
    await seedDatabase();
  }
}

// In-Memory Model Wrapper for Database Fallback
class ModelWrapper<T extends { id: string }> {
  private model: mongoose.Model<any>;
  private inMemoryData: T[] = [];

  constructor(model: mongoose.Model<any>) {
    this.model = model;
  }

  private isConnected(): boolean {
    return mongoose.connection.readyState === 1;
  }

  private wrapDocument(doc: any, isFromDb: boolean) {
    if (!doc) return null;
    if (isFromDb) return doc;

    const self = this;
    const mockDoc: any = {
      ...doc,
      toObject: function() {
        const copy = { ...this };
        delete copy.save;
        delete copy.toObject;
        delete copy.toJSON;
        return copy;
      },
      toJSON: function() {
        const copy = { ...this };
        delete copy.save;
        delete copy.toObject;
        delete copy.toJSON;
        return copy;
      },
      save: async function() {
        const idx = self.inMemoryData.findIndex(item => item.id === doc.id);
        const dataToSave = { ...this };
        delete dataToSave.save;
        delete dataToSave.toObject;
        delete dataToSave.toJSON;
        if (idx !== -1) {
          self.inMemoryData[idx] = dataToSave;
        } else {
          self.inMemoryData.push(dataToSave);
        }
        return this;
      }
    };
    return mockDoc;
  }

  private matchQuery(item: any, query: any): boolean {
    if (!query || Object.keys(query).length === 0) return true;

    for (const [key, val] of Object.entries(query)) {
      if (key === '$or' && Array.isArray(val)) {
        if (!val.some(subQuery => this.matchQuery(item, subQuery))) return false;
        continue;
      }

      if (key === '$and' && Array.isArray(val)) {
        if (!val.every(subQuery => this.matchQuery(item, subQuery))) return false;
        continue;
      }

      const itemVal = item[key];

      if (val && typeof val === 'object' && !Array.isArray(val)) {
        const queryObj = val as any;
        if ('$in' in queryObj && Array.isArray(queryObj.$in)) {
          if (!queryObj.$in.includes(itemVal)) return false;
        }

        if ('$ne' in queryObj) {
          if (itemVal === queryObj.$ne) return false;
        }

        if ('$exists' in queryObj) {
          const exists = queryObj.$exists;
          const hasProp = key in item && item[key] !== undefined && item[key] !== null;
          if (exists && !hasProp) return false;
          if (!exists && hasProp) return false;
        }

        if ('$lt' in queryObj) {
          if (itemVal === null || itemVal === undefined || !(itemVal < queryObj.$lt)) return false;
        }

        if ('$lte' in queryObj) {
          if (itemVal === null || itemVal === undefined || !(itemVal <= queryObj.$lte)) return false;
        }

        if ('$gt' in queryObj) {
          if (itemVal === null || itemVal === undefined || !(itemVal > queryObj.$gt)) return false;
        }

        if ('$gte' in queryObj) {
          if (itemVal === null || itemVal === undefined || !(itemVal >= queryObj.$gte)) return false;
        }

        if ('$regex' in queryObj) {
          try {
            const regex = new RegExp(queryObj.$regex, queryObj.$options || '');
            if (!regex.test(String(itemVal || ''))) return false;
          } catch {
            if (!String(itemVal || '').toLowerCase().includes(String(queryObj.$regex || '').toLowerCase())) return false;
          }
        }

        continue;
      }

      if (itemVal !== val) {
        return false;
      }
    }

    return true;
  }

  findOne(query: any = {}) {
    if (this.isConnected()) {
      return this.model.findOne(query);
    }

    let sortObj: any = null;

    const execute = () => {
      const filtered = this.inMemoryData.filter(item => this.matchQuery(item, query));
      if (sortObj && typeof sortObj === 'object') {
        const entries = Object.entries(sortObj);
        if (entries.length > 0) {
          const [field, order] = entries[0];
          filtered.sort((a: any, b: any) => {
            const aVal = a ? a[field] : undefined;
            const bVal = b ? b[field] : undefined;
            if (aVal < bVal) return order === -1 ? 1 : -1;
            if (aVal > bVal) return order === -1 ? -1 : 1;
            return 0;
          });
        }
      }
      const item = filtered[0];
      return this.wrapDocument(item, false);
    };

    const chain: any = {
      sort: (s: any) => {
        sortObj = s;
        return chain;
      },
      select: () => chain,
      populate: () => chain,
      lean: () => chain,
      exec: async () => execute(),
      then: (resolve: any, reject: any) => {
        return Promise.resolve(execute()).then(resolve, reject);
      },
      catch: (reject: any) => {
        return Promise.resolve(execute()).catch(reject);
      }
    };

    return chain;
  }

  find(query: any = {}) {
    if (this.isConnected()) {
      return this.model.find(query);
    }

    let sortObj: any = null;
    let skipCount = 0;
    let limitCount: number | null = null;

    const execute = () => {
      const filtered = this.inMemoryData.filter(item => this.matchQuery(item, query));
      let wrappedList = filtered.map(item => this.wrapDocument(item, false));

      if (sortObj && typeof sortObj === 'object') {
        const entries = Object.entries(sortObj);
        if (entries.length > 0) {
          const [field, order] = entries[0];
          wrappedList.sort((a: any, b: any) => {
            const aVal = a ? a[field] : undefined;
            const bVal = b ? b[field] : undefined;
            if (aVal < bVal) return order === -1 ? 1 : -1;
            if (aVal > bVal) return order === -1 ? -1 : 1;
            return 0;
          });
        }
      }

      if (skipCount > 0) {
        wrappedList = wrappedList.slice(skipCount);
      }

      if (limitCount !== null && limitCount >= 0) {
        wrappedList = wrappedList.slice(0, limitCount);
      }

      return wrappedList;
    };

    const chain: any = {
      sort: (s: any) => {
        sortObj = s;
        return chain;
      },
      skip: (n: number) => {
        skipCount = Number(n) || 0;
        return chain;
      },
      limit: (n: number) => {
        limitCount = Number(n) || 0;
        return chain;
      },
      select: () => chain,
      populate: () => chain,
      lean: () => chain,
      exec: async () => execute(),
      then: (resolve: any, reject: any) => {
        return Promise.resolve(execute()).then(resolve, reject);
      },
      catch: (reject: any) => {
        return Promise.resolve(execute()).catch(reject);
      }
    };

    return chain;
  }

  countDocuments(query: any = {}) {
    if (this.isConnected()) {
      return this.model.countDocuments(query);
    }

    const execute = () => {
      return this.inMemoryData.filter(item => this.matchQuery(item, query)).length;
    };

    const chain: any = {
      exec: async () => execute(),
      then: (resolve: any, reject: any) => {
        return Promise.resolve(execute()).then(resolve, reject);
      },
      catch: (reject: any) => {
        return Promise.resolve(execute()).catch(reject);
      }
    };

    return chain;
  }

  async create(doc: any) {
    if (this.isConnected()) {
      try {
        const res = await this.model.create(doc);
        return this.wrapDocument(res, true);
      } catch (err: any) {
        if (err && (err.code === 11000 || err.name === 'MongoServerError')) {
          throw err;
        }
        console.error(`[DB Fallback] Mongoose create failed, falling back:`, err);
      }
    }

    // In-memory duplicate key validation simulation
    if (doc.shortCode && this.inMemoryData.some((item: any) => item.shortCode === doc.shortCode && !item.isDeleted)) {
      const err: any = new Error(`E11000 duplicate key error collection: urls index: shortCode_1 dup key: { shortCode: "${doc.shortCode}" }`);
      err.code = 11000;
      throw err;
    }
    if (doc.email && this.inMemoryData.some((item: any) => item.email === doc.email)) {
      const err: any = new Error(`E11000 duplicate key error collection: users index: email_1 dup key: { email: "${doc.email}" }`);
      err.code = 11000;
      throw err;
    }

    const newDoc = { ...doc };
    if (!newDoc.id) {
      newDoc.id = `mock-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    }
    const wrapped = this.wrapDocument(newDoc, false);
    this.inMemoryData.push(wrapped as any);
    return wrapped;
  }

  async insertMany(docs: any[]) {
    if (this.isConnected()) {
      try {
        const res = await this.model.insertMany(docs);
        return res.map(doc => this.wrapDocument(doc, true));
      } catch (err) {
        console.error(`[DB Fallback] Mongoose insertMany failed, falling back:`, err);
      }
    }

    const wrappedDocs = docs.map(doc => {
      const newDoc = { ...doc };
      if (!newDoc.id) {
        newDoc.id = `mock-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
      }
      return this.wrapDocument(newDoc, false);
    });
    this.inMemoryData.push(...(wrappedDocs as any[]));
    return wrappedDocs;
  }

  findOneAndUpdate(query: any, update: any, options: any = {}) {
    if (this.isConnected()) {
      return this.model.findOneAndUpdate(query, update, options);
    }

    const execute = () => {
      const idx = this.inMemoryData.findIndex(item => this.matchQuery(item, query));
      if (idx === -1) return null;

      const current = this.inMemoryData[idx];
      let updated = { ...current };

      if (update.$inc) {
        for (const [key, val] of Object.entries(update.$inc)) {
          (updated as any)[key] = (Number((updated as any)[key]) || 0) + Number(val);
        }
      }
      if (update.$set) {
        updated = { ...updated, ...update.$set };
      }

      this.inMemoryData[idx] = updated;
      return this.wrapDocument(updated, false);
    };

    const chain: any = {
      select: () => chain,
      populate: () => chain,
      lean: () => chain,
      exec: async () => execute(),
      then: (resolve: any, reject: any) => {
        return Promise.resolve(execute()).then(resolve, reject);
      },
      catch: (reject: any) => {
        return Promise.resolve(execute()).catch(reject);
      }
    };

    return chain;
  }

  async updateOne(query: any, update: any) {
    if (this.isConnected()) {
      try {
        return await this.model.updateOne(query, update);
      } catch (err) {
        console.error(`[DB Fallback] Mongoose updateOne failed, falling back:`, err);
      }
    }

    const idx = this.inMemoryData.findIndex(item => this.matchQuery(item, query));
    if (idx === -1) return { nModified: 0 };

    const current = this.inMemoryData[idx];
    let updated = { ...current };

    if (update.$inc) {
      for (const [key, val] of Object.entries(update.$inc)) {
        updated[key] = (Number(updated[key]) || 0) + Number(val);
      }
    }
    if (update.$set) {
      updated = { ...updated, ...update.$set };
    }

    this.inMemoryData[idx] = updated;
    return { nModified: 1 };
  }

  async updateMany(query: any, update: any) {
    if (this.isConnected()) {
      try {
        return await this.model.updateMany(query, update);
      } catch (err) {
        console.error(`[DB Fallback] Mongoose updateMany failed, falling back:`, err);
      }
    }

    let modifiedCount = 0;
    this.inMemoryData = this.inMemoryData.map(item => {
      if (this.matchQuery(item, query)) {
        modifiedCount++;
        let updated = { ...item };
        if (update.$set) {
          updated = { ...updated, ...update.$set };
        }
        return updated;
      }
      return item;
    });

    return { nModified: modifiedCount };
  }

  async deleteOne(query: any) {
    if (this.isConnected()) {
      try {
        return await this.model.deleteOne(query);
      } catch (err) {
        console.error(`[DB Fallback] Mongoose deleteOne failed, falling back:`, err);
      }
    }

    const idx = this.inMemoryData.findIndex(item => this.matchQuery(item, query));
    if (idx !== -1) {
      this.inMemoryData.splice(idx, 1);
      return { deletedCount: 1 };
    }
    return { deletedCount: 0 };
  }

  async deleteMany(query: any) {
    if (this.isConnected()) {
      try {
        return await this.model.deleteMany(query);
      } catch (err) {
        console.error(`[DB Fallback] Mongoose deleteMany failed, falling back:`, err);
      }
    }

    const initialLength = this.inMemoryData.length;
    this.inMemoryData = this.inMemoryData.filter(item => !this.matchQuery(item, query));
    return { deletedCount: initialLength - this.inMemoryData.length };
  }
}

// Interfaces corresponding to Mongoose Documents
export interface User {
  id: string;
  email: string;
  passwordHash: string;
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

// ---------------- Mongoose Schemas ----------------

const UserSchema = new Schema<User & Document>({
  id: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true, index: true },
  passwordHash: { type: String, required: true },
  name: { type: String, required: true },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  isBlocked: { type: Boolean, default: false },
  isVerified: { type: Boolean, default: false },
  createdAt: { type: String, default: () => new Date().toISOString() }
});

const UrlSchema = new Schema<Url & Document>({
  id: { type: String, required: true, unique: true },
  userId: { type: String, index: true, default: null },
  originalUrl: { type: String, required: true },
  shortCode: { type: String, required: true, unique: true, index: true },
  customAlias: { type: String },
  expiresAt: { type: String },
  passwordHash: { type: String },
  isEnabled: { type: Boolean, default: true },
  isDeleted: { type: Boolean, default: false },
  clicksCount: { type: Number, default: 0 },
  createdAt: { type: String, default: () => new Date().toISOString() },
  updatedAt: { type: String, default: () => new Date().toISOString() }
});

const ClickAnalyticsSchema = new Schema<ClickAnalytics & Document>({
  id: { type: String, required: true, unique: true },
  urlId: { type: String, required: true, index: true },
  shortCode: { type: String, required: true, index: true },
  timestamp: { type: String, default: () => new Date().toISOString() },
  ip: { type: String, required: true },
  userAgent: { type: String, required: true },
  country: { type: String, required: true },
  city: { type: String, required: true },
  referrer: { type: String, required: true },
  browser: { type: String, required: true },
  device: { type: String, required: true },
  os: { type: String, required: true },
  isUnique: { type: Boolean, default: false }
});

const ApiKeySchema = new Schema<ApiKey & Document>({
  id: { type: String, required: true, unique: true },
  userId: { type: String, required: true, index: true },
  key: { type: String, required: true, unique: true, index: true },
  name: { type: String, required: true },
  usageCount: { type: Number, default: 0 },
  createdAt: { type: String, default: () => new Date().toISOString() },
  lastUsedAt: { type: String }
});

const SystemLogSchema = new Schema<SystemLog & Document>({
  id: { type: String, required: true, unique: true },
  level: { type: String, enum: ['info', 'warn', 'error', 'auth', 'api', 'admin'], required: true },
  message: { type: String, required: true },
  timestamp: { type: String, default: () => new Date().toISOString() },
  metadata: { type: Schema.Types.Mixed }
});

// Compile Mongoose Raw Models
const RawUserModel = mongoose.model<User & Document>('User', UserSchema);
const RawUrlModel = mongoose.model<Url & Document>('Url', UrlSchema);
const RawClickModel = mongoose.model<ClickAnalytics & Document>('Click', ClickAnalyticsSchema);
const RawApiKeyModel = mongoose.model<ApiKey & Document>('ApiKey', ApiKeySchema);
const RawLogModel = mongoose.model<SystemLog & Document>('SystemLog', SystemLogSchema);

// Wrap Mongoose Models with local in-memory fallbacks
export const UserModel = new ModelWrapper<User>(RawUserModel) as any;
export const UrlModel = new ModelWrapper<Url>(RawUrlModel) as any;
export const ClickModel = new ModelWrapper<ClickAnalytics>(RawClickModel) as any;
export const ApiKeyModel = new ModelWrapper<ApiKey>(RawApiKeyModel) as any;
export const LogModel = new ModelWrapper<SystemLog>(RawLogModel) as any;

// Password Hashing helpers using bcryptjs
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export function hashPasswordSync(password: string): string {
  return bcrypt.hashSync(password, 10);
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// LocalDb compatibility class for logging and generic state
class LocalDbFacade {
  public async log(level: SystemLog['level'], message: string, metadata?: any) {
    try {
      const newLog = {
        id: `log-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        level,
        message,
        timestamp: new Date().toISOString(),
        metadata
      };
      await LogModel.create(newLog);
    } catch (err) {
      console.error('[Logger] Failed to write log to MongoDB:', err);
    }
  }

  // No-op persist for backwards compatibility (Mongoose autosaves changes)
  public persist() {}
}

export const db = new LocalDbFacade();
export default db;

// ---------------- Database Seeding ----------------
async function seedDatabase() {
  try {
    const userCount = await UserModel.countDocuments();
    if (userCount > 0) {
      console.log('[Database] Database is already populated. Skipping seeding.');
      return;
    }

    console.log('[Database] Database is empty. Running seeding routine...');

    // 1. Create seed users
    const adminPasswordHash = hashPasswordSync('admin123');
    const demoPasswordHash = hashPasswordSync('password');

    const seedUsers = [
      {
        id: 'admin-1',
        email: 'admin@slk.io',
        passwordHash: adminPasswordHash,
        name: 'Platform Administrator',
        role: 'admin' as const,
        isBlocked: false,
        isVerified: true,
        createdAt: new Date().toISOString()
      },
      {
        id: 'user-1',
        email: 'demo@slk.io',
        passwordHash: demoPasswordHash,
        name: 'Demo User',
        role: 'user' as const,
        isBlocked: false,
        isVerified: true,
        createdAt: new Date().toISOString()
      }
    ];

    await UserModel.insertMany(seedUsers);
    console.log('[Database] Users seeded successfully.');

    // 2. Create seed URLs
    const seedUrls = [
      {
        id: 'url-1',
        userId: 'user-1',
        originalUrl: 'https://google.com',
        shortCode: 'google',
        customAlias: 'google',
        isEnabled: true,
        isDeleted: false,
        clicksCount: 154,
        createdAt: new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString(),
        updatedAt: new Date(Date.now() - 10 * 24 * 3600 * 1000).toISOString()
      },
      {
        id: 'url-2',
        userId: 'user-1',
        originalUrl: 'https://github.com/google',
        shortCode: 'ghg',
        isEnabled: true,
        isDeleted: false,
        clicksCount: 89,
        createdAt: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString(),
        updatedAt: new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString()
      },
      {
        id: 'url-3',
        userId: 'user-1',
        originalUrl: 'https://news.ycombinator.com',
        shortCode: 'hn-top',
        customAlias: 'hn-top',
        isEnabled: true,
        isDeleted: false,
        clicksCount: 42,
        createdAt: new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString(),
        updatedAt: new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString()
      }
    ];

    await UrlModel.insertMany(seedUrls);
    console.log('[Database] URLs seeded successfully.');

    // 3. Create seed API keys
    const seedApiKeys = [
      {
        id: 'key-1',
        userId: 'user-1',
        key: 'slk_live_demo_api_key_99ffaa77',
        name: 'Default Production Key',
        usageCount: 12,
        createdAt: new Date().toISOString()
      }
    ];

    await ApiKeyModel.insertMany(seedApiKeys);
    console.log('[Database] API Keys seeded successfully.');

    // 4. Create seed Clicks
    const browsers = ['Chrome', 'Safari', 'Firefox', 'Edge'];
    const devices = ['Desktop', 'Mobile', 'Tablet'];
    const oss = ['Windows', 'macOS', 'iOS', 'Android', 'Linux'];
    const countries = ['United States', 'India', 'Germany', 'United Kingdom', 'Canada', 'Australia', 'Japan'];
    const cities: { [key: string]: string[] } = {
      'United States': ['New York', 'San Francisco', 'Los Angeles', 'Chicago'],
      'India': ['Mumbai', 'Bangalore', 'Delhi', 'Pune'],
      'Germany': ['Berlin', 'Munich', 'Frankfurt', 'Hamburg'],
      'United Kingdom': ['London', 'Manchester', 'Birmingham'],
      'Canada': ['Toronto', 'Vancouver', 'Montreal'],
      'Australia': ['Sydney', 'Melbourne', 'Brisbane'],
      'Japan': ['Tokyo', 'Osaka', 'Kyoto']
    };
    const referrers = ['https://twitter.com', 'https://linkedin.com', 'https://github.com', 'https://news.ycombinator.com', 'Direct', 'https://facebook.com'];

    const seedClicks: any[] = [];
    let clickIdCounter = 1;

    for (const url of seedUrls) {
      const total = url.clicksCount;
      for (let i = 0; i < total; i++) {
        const daysAgo = Math.floor(Math.random() * 10);
        const hoursAgo = Math.floor(Math.random() * 24);
        const timestamp = new Date(Date.now() - (daysAgo * 24 + hoursAgo) * 3600 * 1000).toISOString();
        
        const country = countries[Math.floor(Math.random() * countries.length)];
        const countryCities = cities[country] || ['Default City'];
        const city = countryCities[Math.floor(Math.random() * countryCities.length)];
        const referrer = referrers[Math.floor(Math.random() * referrers.length)];
        const browser = browsers[Math.floor(Math.random() * browsers.length)];
        const device = devices[Math.floor(Math.random() * devices.length)];
        const os = oss[Math.floor(Math.random() * oss.length)];

        seedClicks.push({
          id: `click-${clickIdCounter++}`,
          urlId: url.id,
          shortCode: url.shortCode,
          timestamp,
          ip: `192.168.1.${Math.floor(Math.random() * 254) + 1}`,
          userAgent: `Mozilla/5.0 (${os}; Intel...) Browser/${browser}`,
          country,
          city,
          referrer,
          browser,
          device,
          os,
          isUnique: Math.random() > 0.3
        });
      }
    }

    await ClickModel.insertMany(seedClicks);
    console.log('[Database] Clicks seeded successfully.');

    // 5. System log initialization
    await LogModel.create({
      id: 'log-1',
      level: 'info',
      message: 'System database initialized with MongoDB Atlas successfully',
      timestamp: new Date().toISOString()
    });

    console.log('[Database] Seeding routine completed perfectly.');
  } catch (err) {
    console.error('[Database] Seeding routine encountered an error:', err);
  }
}
