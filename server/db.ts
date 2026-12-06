import mysql, { Pool, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import fs from 'fs';
import path from 'path';

export interface ProductEntity {
  id: string;
  userId: string;
  productName: string;
  brand: string;
  barcode: string;
  category: string;
  packageSize: string;
  quantity: number;
  unit: string;
  batchNumber: string;
  manufacturingDate?: string | null;
  expiryDate: string; // YYYY-MM-DD
  expiryType: 'expiry' | 'use_by' | 'best_before' | 'unknown';
  datePrecision: 'DAY' | 'MONTH' | 'YEAR';
  source: 'barcode' | 'camera' | 'uploaded_image' | 'manual' | 'combined';
  notes: string;
  status: 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRING_TODAY' | 'EXPIRING_TOMORROW' | 'EXPIRED' | 'CONSUMED' | 'DISCARDED';
  confidenceScore: number;
  imageUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationEntity {
  id: string;
  userId: string;
  productId: string;
  productName: string;
  notificationDate: string;
  notificationType:
    | 'EXPIRING_IN_5_DAYS'
    | 'EXPIRING_IN_4_DAYS'
    | 'EXPIRING_IN_3_DAYS'
    | 'EXPIRING_IN_2_DAYS'
    | 'EXPIRING_TOMORROW'
    | 'EXPIRING_TODAY'
    | 'EXPIRED';
  message: string;
  isRead: boolean;
  sent: boolean;
  createdAt: string;
}

export interface NotificationSettingsEntity {
  enabled: boolean;
  notificationTime: string;
  expiryDayEnabled: boolean;
  postExpiryEnabled: boolean;
  remindDaysBefore: number;
  customIntervalDays: number;
}

export interface AuditLogEntity {
  id: string;
  userId: string;
  action: string;
  entityType: string;
  entityId: string;
  description: string;
  createdAt: string;
}

export interface UserEntity {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  created_at: string;
}

interface LocalStoreSchema {
  isPristineSeed?: boolean;
  users: UserEntity[];
  products: ProductEntity[];
  notifications: NotificationEntity[];
  auditLogs: AuditLogEntity[];
  notificationSettings: NotificationSettingsEntity;
}

const DEFAULT_SETTINGS: NotificationSettingsEntity = {
  enabled: true,
  notificationTime: '08:00',
  expiryDayEnabled: true,
  postExpiryEnabled: true,
  remindDaysBefore: 5,
  customIntervalDays: 10,
};

const VALID_EXPIRY_TYPES = new Set(['expiry', 'use_by', 'best_before', 'unknown']);
const VALID_PRECISIONS = new Set(['DAY', 'MONTH', 'YEAR']);
const VALID_SOURCES = new Set(['barcode', 'camera', 'uploaded_image', 'manual', 'combined']);
const VALID_STATUSES = new Set([
  'ACTIVE',
  'EXPIRING_SOON',
  'EXPIRING_TODAY',
  'EXPIRING_TOMORROW',
  'EXPIRED',
  'CONSUMED',
  'DISCARDED',
]);

function normalizeExpiryType(v?: string): ProductEntity['expiryType'] {
  return v && VALID_EXPIRY_TYPES.has(v) ? (v as ProductEntity['expiryType']) : 'expiry';
}
function normalizePrecision(v?: string): ProductEntity['datePrecision'] {
  return v && VALID_PRECISIONS.has(v) ? (v as ProductEntity['datePrecision']) : 'DAY';
}
function normalizeSource(v?: string): ProductEntity['source'] {
  return v && VALID_SOURCES.has(v) ? (v as ProductEntity['source']) : 'manual';
}
function normalizeStatus(v?: string): ProductEntity['status'] {
  return v && VALID_STATUSES.has(v) ? (v as ProductEntity['status']) : 'ACTIVE';
}

function buildSeedStore(): LocalStoreSchema {
  const today = new Date();
  const format = (d: Date) => d.toISOString().split('T')[0];

  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const in3Days = new Date(today);
  in3Days.setDate(today.getDate() + 3);
  const in5Days = new Date(today);
  in5Days.setDate(today.getDate() + 5);
  const in12Days = new Date(today);
  in12Days.setDate(today.getDate() + 12);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  const nowIso = new Date().toISOString();

  return {
    isPristineSeed: true,
    users: [
      {
        id: '1',
        name: 'Demo User',
        email: 'demo@expirybox.local',
        password_hash: '$2a$12$e80yqVwI3c3BfgLzI7hRweDqYd15aH3XNq1hG1U6.nCpmhXW5i3.C',
        created_at: nowIso,
      },
    ],
    products: [
      {
        id: '1',
        userId: '1',
        productName: 'Fresh Whole Milk 1L',
        brand: 'Horizon Organic',
        barcode: '025293600270',
        category: 'Dairy',
        packageSize: '1 Liter',
        quantity: 2,
        unit: 'bottles',
        batchNumber: 'M-2026-OCT',
        manufacturingDate: format(new Date(today.getTime() - 6 * 86400000)),
        expiryDate: format(tomorrow),
        expiryType: 'use_by',
        datePrecision: 'DAY',
        source: 'barcode',
        notes: 'Keep chilled at 4°C',
        status: 'EXPIRING_TOMORROW',
        confidenceScore: 0.98,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: '2',
        userId: '1',
        productName: 'Artisan Sourdough Loaf',
        brand: 'Bakery Fresh',
        barcode: '041220789012',
        category: 'Bakery',
        packageSize: '500g',
        quantity: 1,
        unit: 'loaf',
        batchNumber: 'B-1092',
        manufacturingDate: format(new Date(today.getTime() - 2 * 86400000)),
        expiryDate: format(in3Days),
        expiryType: 'best_before',
        datePrecision: 'DAY',
        source: 'camera',
        notes: 'Store in dry bread box',
        status: 'EXPIRING_SOON',
        confidenceScore: 0.95,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: '3',
        userId: '1',
        productName: 'Hydrating Day Cream SPF 30',
        brand: 'CeraVe',
        barcode: '3606000537452',
        category: 'Skincare',
        packageSize: '50 ml',
        quantity: 1,
        unit: 'jar',
        batchNumber: 'LOT-9921',
        manufacturingDate: format(new Date(today.getTime() - 180 * 86400000)),
        expiryDate: format(in5Days),
        expiryType: 'expiry',
        datePrecision: 'DAY',
        source: 'combined',
        notes: 'High sun protection moisturizer',
        status: 'EXPIRING_SOON',
        confidenceScore: 0.92,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: '4',
        userId: '1',
        productName: 'Grain-Free Salmon Dog Food',
        brand: 'Blue Buffalo',
        barcode: '859610001234',
        category: 'Pet Food',
        packageSize: '2.5 kg',
        quantity: 1,
        unit: 'bag',
        batchNumber: 'BB-44281',
        manufacturingDate: format(new Date(today.getTime() - 90 * 86400000)),
        expiryDate: format(in12Days),
        expiryType: 'best_before',
        datePrecision: 'DAY',
        source: 'barcode',
        notes: 'Complete nutrition for adult dogs',
        status: 'ACTIVE',
        confidenceScore: 0.99,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: '5',
        userId: '1',
        productName: 'Organic Diced Tomatoes',
        brand: 'Muir Glen',
        barcode: '043000014022',
        category: 'Food',
        packageSize: '400g',
        quantity: 1,
        unit: 'can',
        batchNumber: 'LOT-7821',
        manufacturingDate: format(new Date(today.getTime() - 365 * 86400000)),
        expiryDate: format(yesterday),
        expiryType: 'best_before',
        datePrecision: 'DAY',
        source: 'manual',
        notes: 'Expired yesterday - inspect before discarding',
        status: 'EXPIRED',
        confidenceScore: 1.0,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    notifications: [
      {
        id: 'notif-1',
        userId: '1',
        productId: '1',
        productName: 'Fresh Whole Milk 1L',
        notificationDate: format(today),
        notificationType: 'EXPIRING_TOMORROW',
        message: 'Fresh Whole Milk 1L expires tomorrow!',
        isRead: false,
        sent: true,
        createdAt: nowIso,
      },
      {
        id: 'notif-2',
        userId: '1',
        productId: '2',
        productName: 'Artisan Sourdough Loaf',
        notificationDate: format(today),
        notificationType: 'EXPIRING_IN_3_DAYS',
        message: 'Artisan Sourdough Loaf expires in 3 days.',
        isRead: false,
        sent: true,
        createdAt: nowIso,
      },
      {
        id: 'notif-3',
        userId: '1',
        productId: '3',
        productName: 'Hydrating Day Cream SPF 30',
        notificationDate: format(today),
        notificationType: 'EXPIRING_IN_5_DAYS',
        message: 'Hydrating Day Cream SPF 30 expires in 5 days.',
        isRead: true,
        sent: true,
        createdAt: nowIso,
      },
      {
        id: 'notif-4',
        userId: '1',
        productId: '5',
        productName: 'Organic Diced Tomatoes',
        notificationDate: format(today),
        notificationType: 'EXPIRED',
        message: 'Organic Diced Tomatoes expired yesterday.',
        isRead: false,
        sent: true,
        createdAt: nowIso,
      },
    ],
    auditLogs: [
      {
        id: 'log-1',
        userId: '1',
        action: 'SYSTEM_SEED',
        entityType: 'PRODUCTS',
        entityId: 'ALL',
        description: 'Initialized seed data with 5 demonstration products.',
        createdAt: nowIso,
      },
    ],
    notificationSettings: { ...DEFAULT_SETTINGS },
  };
}

class ExpiryDatabase {
  private pool: Pool | null = null;
  private mysqlConnected = false;
  private dbHost = 'localhost:3306';
  private dbName = 'expirybox';
  private storeFile = path.resolve(process.cwd(), '.data', 'expirybox-db.json');
  private localStore: LocalStoreSchema;

  constructor() {
    this.localStore = this.loadLocalStore();
  }

  private parseDbUrl(rawUrl: string): {
    host: string;
    port: number;
    database: string;
    username?: string;
    password?: string;
    useSsl: boolean;
  } {
    const normalized = rawUrl.trim().replace(/^jdbc:/i, '');
    const parsed = new URL(normalized);
    const dbFromPath = parsed.pathname.replace(/^\//, '').trim();
    const sslParam = parsed.searchParams.get('useSSL');
    return {
      host: parsed.hostname || 'localhost',
      port: parsed.port ? parseInt(parsed.port, 10) : 3306,
      database: dbFromPath || 'expirybox',
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      useSsl: sslParam === 'true',
    };
  }

  private loadLocalStore(): LocalStoreSchema {
    try {
      if (fs.existsSync(this.storeFile)) {
        const raw = fs.readFileSync(this.storeFile, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
          isPristineSeed: typeof parsed.isPristineSeed === 'boolean' ? parsed.isPristineSeed : false,
          users: Array.isArray(parsed.users) ? parsed.users : buildSeedStore().users,
          products: Array.isArray(parsed.products) ? parsed.products : [],
          notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          notificationSettings: parsed.notificationSettings || { ...DEFAULT_SETTINGS },
        };
      }
    } catch (err) {
      console.warn('[ExpiryBox DB] Failed to read local store, reinitializing:', err);
    }
    const seed = buildSeedStore();
    this.saveLocalStore(seed);
    return seed;
  }

  private saveLocalStore(store: LocalStoreSchema = this.localStore) {
    try {
      const dir = path.dirname(this.storeFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmpFile = `${this.storeFile}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf-8');
      fs.renameSync(tmpFile, this.storeFile);
    } catch (err) {
      console.warn('[ExpiryBox DB] Could not persist local store file:', err);
    }
  }

  async init(): Promise<void> {
    const defaultDbUrl = 'jdbc:mysql://localhost:3306/expirybox?useSSL=false&serverTimezone=UTC&characterEncoding=UTF-8';
    const envDbUrl = process.env.DB_URL?.trim();
    const isPlaceholderUrl = !envDbUrl || /^MY_/i.test(envDbUrl);
    const rawDbUrl = isPlaceholderUrl ? defaultDbUrl : envDbUrl;
    const hasExplicitConfig = Boolean(!isPlaceholderUrl || process.env.DB_USERNAME?.trim());

    let host = 'localhost';
    let port = 3306;
    let database = 'expirybox';
    let urlUser: string | undefined;
    let urlPassword: string | undefined;
    let useSsl = false;

    try {
      const parsed = this.parseDbUrl(rawDbUrl);
      host = parsed.host;
      port = parsed.port;
      database = parsed.database;
      urlUser = parsed.username;
      urlPassword = parsed.password;
      useSsl = parsed.useSsl;
    } catch (err: any) {
      console.warn(`[ExpiryBox DB] Invalid DB_URL format (${err?.message}). Using persistent local store.`);
      return;
    }

    const user = process.env.DB_USERNAME?.trim() || urlUser || 'root';
    const password = process.env.DB_PASSWORD ?? urlPassword ?? '';

    this.dbName = database;
    this.dbHost = `${host}:${port}`;

    try {
      const connectTimeout = hasExplicitConfig ? 3500 : 800;
      const bootstrapConn = await mysql.createConnection({
        host,
        port,
        user,
        password,
        ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
        connectTimeout,
      });
      await bootstrapConn.query(
        `CREATE DATABASE IF NOT EXISTS \`${database.replace(/[^a-zA-Z0-9_]/g, '')}\` DEFAULT CHARACTER SET utf8mb4 DEFAULT COLLATE utf8mb4_unicode_ci`
      );
      await bootstrapConn.end();

      this.pool = mysql.createPool({
        host,
        port,
        user,
        password,
        database,
        ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
        dateStrings: true,
        waitForConnections: true,
        connectionLimit: 10,
        connectTimeout,
      });
      await this.pool.query('SELECT 1');
      await this.ensureMySqlSchema();
      this.mysqlConnected = true;
      console.log(`[ExpiryBox DB] Connected to MySQL database '${database}' (${this.dbHost})`);
    } catch (err: any) {
      this.pool = null;
      this.mysqlConnected = false;
      if (hasExplicitConfig) {
        console.warn(`[ExpiryBox DB] MySQL connection unavailable (${err?.message}). Using persistent local store.`);
      } else {
        console.log('[ExpiryBox DB] Local MySQL server not detected. Using persistent local relational store (.data/expirybox-db.json).');
      }
    }
  }

  private async ensureMySqlSchema(): Promise<void> {
    if (!this.pool) return;

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        name VARCHAR(120) NOT NULL,
        email VARCHAR(190) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uk_users_email (email)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS products (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id BIGINT UNSIGNED NOT NULL,
        product_name VARCHAR(255) NOT NULL,
        brand VARCHAR(150) DEFAULT NULL,
        barcode VARCHAR(64) DEFAULT NULL,
        category VARCHAR(60) NOT NULL DEFAULT 'Other',
        package_size VARCHAR(80) DEFAULT NULL,
        quantity INT UNSIGNED NOT NULL DEFAULT 1,
        unit VARCHAR(40) DEFAULT 'pcs',
        batch_number VARCHAR(100) DEFAULT NULL,
        manufacturing_date DATE DEFAULT NULL,
        expiry_date DATE NOT NULL,
        expiry_type ENUM('expiry', 'use_by', 'best_before', 'unknown') NOT NULL DEFAULT 'expiry',
        date_precision ENUM('DAY', 'MONTH', 'YEAR') NOT NULL DEFAULT 'DAY',
        source ENUM('barcode', 'camera', 'uploaded_image', 'manual', 'combined') NOT NULL DEFAULT 'manual',
        notes TEXT DEFAULT NULL,
        status ENUM('ACTIVE', 'EXPIRING_SOON', 'EXPIRING_TODAY', 'EXPIRING_TOMORROW', 'EXPIRED', 'CONSUMED', 'DISCARDED', 'REMOVED') NOT NULL DEFAULT 'ACTIVE',
        confidence_score DECIMAL(4,3) DEFAULT 1.000,
        image_url MEDIUMTEXT DEFAULT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_products_user_id (user_id),
        KEY idx_products_expiry_date (expiry_date),
        KEY idx_products_user_status (user_id, status),
        KEY idx_products_user_expiry (user_id, expiry_date),
        KEY idx_products_barcode (barcode),
        CONSTRAINT fk_products_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Add image_url column safely if connecting to an older schema
    try {
      const [cols] = await this.pool.query<RowDataPacket[]>(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'image_url'`
      );
      if (cols.length === 0) {
        await this.pool.query(`ALTER TABLE products ADD COLUMN image_url MEDIUMTEXT DEFAULT NULL AFTER confidence_score`);
      }
    } catch {
      // ignore if permissions restrict INFORMATION_SCHEMA
    }

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id BIGINT UNSIGNED NOT NULL,
        product_id BIGINT UNSIGNED NOT NULL,
        notification_date DATE NOT NULL,
        notification_type ENUM(
          'EXPIRING_IN_5_DAYS',
          'EXPIRING_IN_4_DAYS',
          'EXPIRING_IN_3_DAYS',
          'EXPIRING_IN_2_DAYS',
          'EXPIRING_TOMORROW',
          'EXPIRING_TODAY',
          'EXPIRED'
        ) NOT NULL,
        message VARCHAR(500) NOT NULL,
        is_read TINYINT(1) NOT NULL DEFAULT 0,
        sent TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uk_user_product_notif_unique (user_id, product_id, notification_date, notification_type),
        KEY idx_notifications_user_unread (user_id, is_read),
        KEY idx_notifications_date (notification_date),
        CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT fk_notifications_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS notification_settings (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id BIGINT UNSIGNED NOT NULL,
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        notification_time TIME NOT NULL DEFAULT '08:00:00',
        expiry_day_enabled TINYINT(1) NOT NULL DEFAULT 1,
        post_expiry_enabled TINYINT(1) NOT NULL DEFAULT 1,
        remind_days_before INT NOT NULL DEFAULT 5,
        custom_interval_days INT NOT NULL DEFAULT 10,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uk_notification_settings_user (user_id),
        CONSTRAINT fk_notif_settings_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    try {
      const [cols] = await this.pool.query<RowDataPacket[]>(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notification_settings' AND COLUMN_NAME = 'custom_interval_days'`
      );
      if (cols.length === 0) {
        await this.pool.query(`ALTER TABLE notification_settings ADD COLUMN custom_interval_days INT NOT NULL DEFAULT 10 AFTER remind_days_before`);
      }
    } catch {
      // ignore
    }

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id BIGINT UNSIGNED DEFAULT NULL,
        action VARCHAR(60) NOT NULL,
        entity_type VARCHAR(60) NOT NULL,
        entity_id BIGINT UNSIGNED DEFAULT NULL,
        description VARCHAR(500) NOT NULL,
        ip_address VARCHAR(45) DEFAULT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_audit_logs_user (user_id),
        KEY idx_audit_logs_action (action),
        KEY idx_audit_logs_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Ensure default user id=1 exists so foreign keys succeed without overwriting existing users
    const [users] = await this.pool.query<RowDataPacket[]>('SELECT id FROM users WHERE id = 1 LIMIT 1');
    if (users.length === 0) {
      await this.pool.query(
        `INSERT INTO users (id, name, email, password_hash) VALUES (1, 'Demo User', 'demo@expirybox.local', '$2a$12$e80yqVwI3c3BfgLzI7hRweDqYd15aH3XNq1hG1U6.nCpmhXW5i3.C') ON DUPLICATE KEY UPDATE name = VALUES(name)`
      );
    }

    const [settingsRows] = await this.pool.query<RowDataPacket[]>('SELECT id FROM notification_settings WHERE user_id = 1 LIMIT 1');
    if (settingsRows.length === 0) {
      await this.pool.query(
        `INSERT INTO notification_settings (user_id, enabled, notification_time, expiry_day_enabled, post_expiry_enabled, remind_days_before, custom_interval_days) VALUES (1, 1, '08:00:00', 1, 1, 5, 10)`
      );
    }
  }

  getStatus() {
    return {
      mode: this.mysqlConnected ? ('mysql' as const) : ('local_persistent' as const),
      engine: this.mysqlConnected
        ? `MySQL 8.0 Pool (${this.dbHost} / ${this.dbName})`
        : 'Persistent Local Relational Store (.data/expirybox-db.json — MySQL Schema Ready)',
      connected: true,
      mysqlConnected: this.mysqlConnected,
      database: this.dbName,
      isPristineSeed: this.mysqlConnected ? false : Boolean(this.localStore.isPristineSeed),
    };
  }

  private mapProductRow(row: RowDataPacket): ProductEntity {
    return {
      id: String(row.id),
      userId: String(row.user_id),
      productName: row.product_name || '',
      brand: row.brand || '',
      barcode: row.barcode || '',
      category: row.category || 'Other',
      packageSize: row.package_size || '1 unit',
      quantity: Number(row.quantity) || 1,
      unit: row.unit || 'pcs',
      batchNumber: row.batch_number || '',
      manufacturingDate: row.manufacturing_date ? String(row.manufacturing_date).slice(0, 10) : null,
      expiryDate: String(row.expiry_date).slice(0, 10),
      expiryType: normalizeExpiryType(row.expiry_type),
      datePrecision: normalizePrecision(row.date_precision),
      source: normalizeSource(row.source),
      notes: row.notes || '',
      status: normalizeStatus(row.status),
      confidenceScore: Number(row.confidence_score ?? 1),
      imageUrl: row.image_url || '',
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    };
  }

  async listProducts(userId = '1'): Promise<ProductEntity[]> {
    if (this.pool && this.mysqlConnected) {
      const uid = Number(userId) || 1;
      const [rows] = await this.pool.query<RowDataPacket[]>(
        'SELECT * FROM products WHERE user_id = ? ORDER BY expiry_date ASC, created_at DESC',
        [uid]
      );
      return rows.map((r) => this.mapProductRow(r));
    }
    return [...this.localStore.products];
  }

  async getProductById(id: string): Promise<ProductEntity | null> {
    if (this.pool && this.mysqlConnected) {
      const numId = Number(id);
      if (!Number.isFinite(numId)) return null;
      const [rows] = await this.pool.query<RowDataPacket[]>('SELECT * FROM products WHERE id = ? LIMIT 1', [numId]);
      return rows.length > 0 ? this.mapProductRow(rows[0]) : null;
    }
    return this.localStore.products.find((p) => p.id === id) || null;
  }

  async findLatestByBarcode(barcode: string): Promise<ProductEntity | null> {
    if (!barcode) return null;
    if (this.pool && this.mysqlConnected) {
      const [rows] = await this.pool.query<RowDataPacket[]>(
        'SELECT * FROM products WHERE barcode = ? ORDER BY updated_at DESC LIMIT 1',
        [barcode]
      );
      return rows.length > 0 ? this.mapProductRow(rows[0]) : null;
    }
    return this.localStore.products.find((p) => p.barcode === barcode) || null;
  }

  async createProduct(input: Omit<ProductEntity, 'id' | 'createdAt' | 'updatedAt'>): Promise<ProductEntity> {
    const expiryType = normalizeExpiryType(input.expiryType);
    const datePrecision = normalizePrecision(input.datePrecision);
    const source = normalizeSource(input.source);
    const status = normalizeStatus(input.status);
    const mfgDate = input.manufacturingDate && input.manufacturingDate.trim() ? input.manufacturingDate.trim() : null;

    if (this.pool && this.mysqlConnected) {
      const uid = Number(input.userId) || 1;
      const [result] = await this.pool.query<ResultSetHeader>(
        `INSERT INTO products (
          user_id, product_name, brand, barcode, category, package_size,
          quantity, unit, batch_number, manufacturing_date, expiry_date,
          expiry_type, date_precision, source, notes, status, confidence_score, image_url
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          uid,
          input.productName,
          input.brand || null,
          input.barcode || null,
          input.category || 'Other',
          input.packageSize || '1 unit',
          Math.max(1, Number(input.quantity) || 1),
          input.unit || 'pcs',
          input.batchNumber || null,
          mfgDate,
          input.expiryDate,
          expiryType,
          datePrecision,
          source,
          input.notes || null,
          status,
          Number(input.confidenceScore ?? 1),
          input.imageUrl || null,
        ]
      );
      const created = await this.getProductById(String(result.insertId));
      if (created) return created;
    }

    const now = new Date().toISOString();
    const newProduct: ProductEntity = {
      ...input,
      id: `prod-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      userId: input.userId || '1',
      manufacturingDate: mfgDate,
      expiryType,
      datePrecision,
      source,
      status,
      createdAt: now,
      updatedAt: now,
    };
    this.localStore.products.push(newProduct);
    this.localStore.isPristineSeed = false;
    this.saveLocalStore();
    return newProduct;
  }

  async updateProduct(id: string, update: Partial<ProductEntity>): Promise<ProductEntity | null> {
    const existing = await this.getProductById(id);
    if (!existing) return null;

    const merged: ProductEntity = {
      ...existing,
      ...update,
      id: existing.id,
      userId: existing.userId,
      expiryType: normalizeExpiryType(update.expiryType ?? existing.expiryType),
      datePrecision: normalizePrecision(update.datePrecision ?? existing.datePrecision),
      source: normalizeSource(update.source ?? existing.source),
      status: normalizeStatus(update.status ?? existing.status),
      manufacturingDate:
        update.manufacturingDate !== undefined
          ? update.manufacturingDate && String(update.manufacturingDate).trim()
            ? String(update.manufacturingDate).trim()
            : null
          : existing.manufacturingDate ?? null,
      quantity: Math.max(1, Number(update.quantity ?? existing.quantity) || 1),
      updatedAt: new Date().toISOString(),
    };

    if (this.pool && this.mysqlConnected) {
      await this.pool.query(
        `UPDATE products SET
          product_name = ?, brand = ?, barcode = ?, category = ?, package_size = ?,
          quantity = ?, unit = ?, batch_number = ?, manufacturing_date = ?, expiry_date = ?,
          expiry_type = ?, date_precision = ?, source = ?, notes = ?, status = ?,
          confidence_score = ?, image_url = ?, updated_at = NOW()
        WHERE id = ?`,
        [
          merged.productName,
          merged.brand || null,
          merged.barcode || null,
          merged.category,
          merged.packageSize || null,
          merged.quantity,
          merged.unit || 'pcs',
          merged.batchNumber || null,
          merged.manufacturingDate || null,
          merged.expiryDate,
          merged.expiryType,
          merged.datePrecision,
          merged.source,
          merged.notes || null,
          merged.status,
          merged.confidenceScore,
          merged.imageUrl || null,
          Number(id),
        ]
      );
      return (await this.getProductById(id)) || merged;
    }

    const idx = this.localStore.products.findIndex((p) => p.id === id);
    if (idx !== -1) {
      this.localStore.products[idx] = merged;
      this.localStore.isPristineSeed = false;
      this.saveLocalStore();
    }
    return merged;
  }

  async updateProductStatus(id: string, status: ProductEntity['status']): Promise<ProductEntity | null> {
    const normalized = normalizeStatus(status);
    if (this.pool && this.mysqlConnected) {
      const [res] = await this.pool.query<ResultSetHeader>(
        'UPDATE products SET status = ?, updated_at = NOW() WHERE id = ?',
        [normalized, Number(id)]
      );
      if (res.affectedRows === 0) return null;
      return this.getProductById(id);
    }

    const prod = this.localStore.products.find((p) => p.id === id);
    if (!prod) return null;
    prod.status = normalized;
    prod.updatedAt = new Date().toISOString();
    this.localStore.isPristineSeed = false;
    this.saveLocalStore();
    return prod;
  }

  async incrementProductQuantity(id: string, delta = 1): Promise<ProductEntity | null> {
    const existing = await this.getProductById(id);
    if (!existing) return null;
    const nextQty = Math.max(1, existing.quantity + delta);
    return this.updateProduct(id, { quantity: nextQty });
  }

  async deleteProduct(id: string): Promise<ProductEntity | null> {
    const existing = await this.getProductById(id);
    if (!existing) return null;

    if (this.pool && this.mysqlConnected) {
      await this.pool.query('DELETE FROM products WHERE id = ?', [Number(id)]);
      return existing;
    }

    const idx = this.localStore.products.findIndex((p) => p.id === id);
    if (idx !== -1) {
      this.localStore.products.splice(idx, 1);
      this.localStore.notifications = this.localStore.notifications.filter((n) => n.productId !== id);
      this.localStore.isPristineSeed = false;
      this.saveLocalStore();
    }
    return existing;
  }

  async listNotifications(userId = '1'): Promise<NotificationEntity[]> {
    if (this.pool && this.mysqlConnected) {
      const uid = Number(userId) || 1;
      const [rows] = await this.pool.query<RowDataPacket[]>(
        `SELECT n.*, p.product_name
         FROM notifications n
         LEFT JOIN products p ON p.id = n.product_id
         WHERE n.user_id = ?
         ORDER BY n.created_at DESC`,
        [uid]
      );
      return rows.map((r) => ({
        id: String(r.id),
        userId: String(r.user_id),
        productId: String(r.product_id),
        productName: r.product_name || 'Tracked Product',
        notificationDate: String(r.notification_date).slice(0, 10),
        notificationType: r.notification_type,
        message: r.message,
        isRead: Boolean(r.is_read),
        sent: Boolean(r.sent),
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      }));
    }
    return [...this.localStore.notifications];
  }

  async ensureNotification(notif: Omit<NotificationEntity, 'id' | 'createdAt'>): Promise<void> {
    if (this.pool && this.mysqlConnected) {
      const uid = Number(notif.userId) || 1;
      const pid = Number(notif.productId);
      if (!Number.isFinite(pid)) return;
      await this.pool.query(
        `INSERT INTO notifications (user_id, product_id, notification_date, notification_type, message, is_read, sent)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE message = VALUES(message)`,
        [uid, pid, notif.notificationDate, notif.notificationType, notif.message, notif.isRead ? 1 : 0, notif.sent ? 1 : 0]
      );
      return;
    }

    const existing = this.localStore.notifications.find(
      (n) =>
        n.userId === notif.userId &&
        n.productId === notif.productId &&
        n.notificationDate === notif.notificationDate &&
        n.notificationType === notif.notificationType
    );
    if (!existing) {
      this.localStore.notifications.unshift({
        ...notif,
        id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        createdAt: new Date().toISOString(),
      });
      this.saveLocalStore();
    }
  }

  async markNotificationRead(id: string): Promise<void> {
    if (this.pool && this.mysqlConnected) {
      await this.pool.query('UPDATE notifications SET is_read = 1 WHERE id = ?', [Number(id)]);
      return;
    }
    const notif = this.localStore.notifications.find((n) => n.id === id);
    if (notif) {
      notif.isRead = true;
      this.saveLocalStore();
    }
  }

  async markAllNotificationsRead(userId = '1'): Promise<void> {
    if (this.pool && this.mysqlConnected) {
      await this.pool.query('UPDATE notifications SET is_read = 1 WHERE user_id = ?', [Number(userId) || 1]);
      return;
    }
    this.localStore.notifications.forEach((n) => (n.isRead = true));
    this.saveLocalStore();
  }

  async getSettings(userId = '1'): Promise<NotificationSettingsEntity> {
    if (this.pool && this.mysqlConnected) {
      const [rows] = await this.pool.query<RowDataPacket[]>(
        'SELECT * FROM notification_settings WHERE user_id = ? LIMIT 1',
        [Number(userId) || 1]
      );
      if (rows.length > 0) {
        const r = rows[0];
        return {
          enabled: Boolean(r.enabled),
          notificationTime: String(r.notification_time || '08:00').slice(0, 5),
          expiryDayEnabled: Boolean(r.expiry_day_enabled),
          postExpiryEnabled: Boolean(r.post_expiry_enabled),
          remindDaysBefore: Number(r.remind_days_before ?? 5),
          customIntervalDays: Number(r.custom_interval_days ?? 10),
        };
      }
      return { ...DEFAULT_SETTINGS };
    }
    return { ...this.localStore.notificationSettings };
  }

  async updateSettings(
    update: Partial<NotificationSettingsEntity>,
    userId = '1'
  ): Promise<NotificationSettingsEntity> {
    const current = await this.getSettings(userId);
    const next: NotificationSettingsEntity = { ...current, ...update };

    if (this.pool && this.mysqlConnected) {
      const uid = Number(userId) || 1;
      const timeStr = next.notificationTime.length === 5 ? `${next.notificationTime}:00` : next.notificationTime;
      await this.pool.query(
        `INSERT INTO notification_settings (
          user_id, enabled, notification_time, expiry_day_enabled, post_expiry_enabled, remind_days_before, custom_interval_days
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          enabled = VALUES(enabled),
          notification_time = VALUES(notification_time),
          expiry_day_enabled = VALUES(expiry_day_enabled),
          post_expiry_enabled = VALUES(post_expiry_enabled),
          remind_days_before = VALUES(remind_days_before),
          custom_interval_days = VALUES(custom_interval_days)`,
        [
          uid,
          next.enabled ? 1 : 0,
          timeStr,
          next.expiryDayEnabled ? 1 : 0,
          next.postExpiryEnabled ? 1 : 0,
          next.remindDaysBefore,
          next.customIntervalDays,
        ]
      );
      return next;
    }

    this.localStore.notificationSettings = next;
    this.localStore.isPristineSeed = false;
    this.saveLocalStore();
    return next;
  }

  async listAuditLogs(userId = '1'): Promise<AuditLogEntity[]> {
    if (this.pool && this.mysqlConnected) {
      const [rows] = await this.pool.query<RowDataPacket[]>(
        'SELECT * FROM audit_logs WHERE user_id = ? OR user_id IS NULL ORDER BY created_at DESC LIMIT 200',
        [Number(userId) || 1]
      );
      return rows.map((r) => ({
        id: String(r.id),
        userId: String(r.user_id || '1'),
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id ? String(r.entity_id) : 'ALL',
        description: r.description,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      }));
    }
    return [...this.localStore.auditLogs];
  }

  async addAuditLog(entry: Omit<AuditLogEntity, 'id' | 'createdAt'>): Promise<void> {
    if (this.pool && this.mysqlConnected) {
      const uid = Number(entry.userId) || 1;
      const numericEntityId = Number(entry.entityId);
      await this.pool.query(
        'INSERT INTO audit_logs (user_id, action, entity_type, entity_id, description) VALUES (?, ?, ?, ?, ?)',
        [uid, entry.action, entry.entityType, Number.isFinite(numericEntityId) ? numericEntityId : null, entry.description]
      );
      return;
    }

    this.localStore.auditLogs.unshift({
      ...entry,
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
      createdAt: new Date().toISOString(),
    });
    if (this.localStore.auditLogs.length > 250) {
      this.localStore.auditLogs.length = 250;
    }
    this.saveLocalStore();
  }

  async listUsers(): Promise<UserEntity[]> {
    if (this.pool && this.mysqlConnected) {
      const [rows] = await this.pool.query<RowDataPacket[]>(
        'SELECT id, name, email, password_hash, created_at FROM users ORDER BY id ASC'
      );
      return rows.map((r) => ({
        id: String(r.id),
        name: r.name,
        email: r.email,
        password_hash: r.password_hash ? '***' : '',
        created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      }));
    }
    return this.localStore.users.map((u) => ({ ...u, password_hash: '***' }));
  }

  async resetSeedData(): Promise<void> {
    const seed = buildSeedStore();
    if (this.pool && this.mysqlConnected) {
      await this.pool.query('DELETE FROM notifications WHERE user_id = 1');
      await this.pool.query('DELETE FROM products WHERE user_id = 1');
      for (const p of seed.products) {
        await this.createProduct({
          userId: '1',
          productName: p.productName,
          brand: p.brand,
          barcode: p.barcode,
          category: p.category,
          packageSize: p.packageSize,
          quantity: p.quantity,
          unit: p.unit,
          batchNumber: p.batchNumber,
          manufacturingDate: p.manufacturingDate,
          expiryDate: p.expiryDate,
          expiryType: p.expiryType,
          datePrecision: p.datePrecision,
          source: p.source,
          notes: p.notes,
          status: p.status,
          confidenceScore: p.confidenceScore,
          imageUrl: p.imageUrl || '',
        });
      }
      await this.addAuditLog({
        userId: '1',
        action: 'SYSTEM_SEED',
        entityType: 'PRODUCTS',
        entityId: 'ALL',
        description: 'Reset demo data with 5 demonstration products.',
      });
      return;
    }

    this.localStore = seed;
    this.saveLocalStore();
  }

  async restoreLocalBackup(backup: {
    products?: Partial<ProductEntity>[];
    notificationSettings?: Partial<NotificationSettingsEntity>;
  }): Promise<boolean> {
    if (this.mysqlConnected || this.localStore.isPristineSeed === false) {
      return false;
    }

    if (Array.isArray(backup.products)) {
      const now = new Date().toISOString();
      this.localStore.products = backup.products
        .filter((p) => p && typeof p.productName === 'string' && typeof p.expiryDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.expiryDate))
        .map((p, idx) => ({
          id: String(p.id || `prod-restored-${Date.now()}-${idx}`),
          userId: String(p.userId || '1'),
          productName: String(p.productName).trim(),
          brand: String(p.brand || ''),
          barcode: String(p.barcode || ''),
          category: String(p.category || 'Other'),
          packageSize: String(p.packageSize || '1 unit'),
          quantity: Math.max(1, Number(p.quantity) || 1),
          unit: String(p.unit || 'pcs'),
          batchNumber: String(p.batchNumber || ''),
          manufacturingDate: p.manufacturingDate && /^\d{4}-\d{2}-\d{2}$/.test(String(p.manufacturingDate))
            ? String(p.manufacturingDate)
            : null,
          expiryDate: String(p.expiryDate),
          expiryType: normalizeExpiryType(p.expiryType),
          datePrecision: normalizePrecision(p.datePrecision),
          source: normalizeSource(p.source),
          notes: String(p.notes || ''),
          status: normalizeStatus(p.status),
          confidenceScore: Number(p.confidenceScore ?? 1),
          imageUrl: typeof p.imageUrl === 'string' ? p.imageUrl : '',
          createdAt: p.createdAt || now,
          updatedAt: p.updatedAt || now,
        }));
    }

    if (backup.notificationSettings && typeof backup.notificationSettings === 'object') {
      this.localStore.notificationSettings = {
        ...DEFAULT_SETTINGS,
        ...backup.notificationSettings,
      };
    }

    this.localStore.isPristineSeed = false;
    this.localStore.auditLogs.unshift({
      id: `log-${Date.now()}`,
      userId: '1',
      action: 'LOCAL_BACKUP_RESTORED',
      entityType: 'PRODUCTS',
      entityId: 'ALL',
      description: `Restored ${this.localStore.products.length} tracked product(s) into local persistent storage.`,
      createdAt: new Date().toISOString(),
    });
    this.saveLocalStore();
    return true;
  }
}

export const db = new ExpiryDatabase();
