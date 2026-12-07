import { Column, type ColumnOptions, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

const API_USES_POSTGRES = /^postgres(?:ql)?:\/\//.test(process.env.DATABASE_URL ?? '');
const jsonColumn = (fallback: Record<string, unknown> | unknown[]): ColumnOptions =>
  API_USES_POSTGRES ? { type: 'jsonb', default: fallback } : { type: 'simple-json', default: JSON.stringify(fallback) };
const NULLABLE_TIMESTAMP_COLUMN: ColumnOptions = { type: API_USES_POSTGRES ? 'timestamptz' : 'datetime', nullable: true };
const TIMESTAMP_COLUMN: ColumnOptions = { type: API_USES_POSTGRES ? 'timestamptz' : 'datetime' };

export type MarketplaceListingStatus = 'draft' | 'published' | 'suspended';
export type MarketplaceOrderStatus = 'pending' | 'paid' | 'refunded' | 'disputed' | 'expired';
export type MarketplaceSubmissionStatus =
  | 'created'
  | 'uploaded'
  | 'validating'
  | 'rejected'
  | 'awaiting_moderation'
  | 'publishing'
  | 'published'
  | 'publication_failed';
export type MarketplacePluginMetadata = {
  artifactType: 'plugin';
  format: 'codex' | 'claude';
  nativeVersion: string;
  reportVersion: number;
  compatibilityReport: Record<string, unknown>;
  componentSummary: Record<string, unknown>;
  permissionSummary: Record<string, unknown>;
  redistributionAttested: boolean;
};
export type MarketplaceArtifactType = 'plugin' | 'tool' | 'toolPack';
export type MarketplaceArtifactMetadata =
  | MarketplacePluginMetadata
  | {
      artifactType: 'tool' | 'toolPack';
      reportVersion: number;
      compatibilityReport: Record<string, unknown>;
      permissionSummary: Record<string, unknown>;
      redistributionAttested: boolean;
    };

@Entity('marketplace_package_submission')
@Index(['sellerTenantId', 'idempotencyKey'], { unique: true })
export class MarketplacePackageSubmissionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') sellerTenantId!: string;
  @Column() idempotencyKey!: string;
  @Column() artifactRef!: string;
  @Column() version!: string;
  @Column() declaredDigest!: string;
  @Column({ type: 'varchar', default: 'plugin' }) artifactType!: MarketplaceArtifactType;
  @Column(jsonColumn({})) commercial!: {
    priceMinor?: number;
    currency?: string;
    licenseCode?: string;
    permissions?: Record<string, unknown>;
    support?: Record<string, unknown>;
    redistributionAttestation?: {
      actorId: string;
      tenantId: string;
      termsVersion: string;
      acceptedAt: string;
      artifactRef: string;
      artifactVersion: string;
      digest: string;
    };
  };
  @Column(jsonColumn({})) pluginMetadata!: MarketplaceArtifactMetadata | Record<string, never>;
  @Column() temporaryObjectKey!: string;
  @Column({ nullable: true }) immutableObjectKey!: string | null;
  @Column({ nullable: true }) etag!: string | null;
  @Column({ type: 'integer', nullable: true }) size!: number | null;
  @Column({ type: 'varchar', default: 'created' }) status!: MarketplaceSubmissionStatus;
  @Column({ type: 'text', nullable: true }) error!: string | null;
  @Column({ nullable: true }) listingVersionId!: string | null;
  @Column({ nullable: true }) publicationRef!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}

@Entity('marketplace_download_ticket')
@Index(['tokenHash'], { unique: true })
export class MarketplaceDownloadTicketEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') tenantId!: string;
  @Column('uuid') listingVersionId!: string;
  @Column() digest!: string;
  @Column() objectKey!: string;
  @Column({ length: 64 }) tokenHash!: string;
  @Column(TIMESTAMP_COLUMN) expiresAt!: Date;
  @Column(NULLABLE_TIMESTAMP_COLUMN) consumedAt!: Date | null;
  @Column(NULLABLE_TIMESTAMP_COLUMN) completedAt!: Date | null;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('marketplace_listing_version')
@Index(['artifactRef', 'version'], { unique: true })
export class MarketplaceListingVersionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() artifactRef!: string;
  @Column() version!: string;
  @Column('uuid') sellerTenantId!: string;
  @Column() digest!: string;
  @Column({ type: 'varchar', default: 'plugin' }) artifactType!: MarketplaceArtifactType;
  @Column({ nullable: true }) objectKey!: string | null;
  @Column({ type: 'integer' }) priceMinor!: number;
  @Column({ length: 3 }) currency!: string;
  @Column() licenseCode!: string;
  @Column(jsonColumn({})) permissions!: Record<string, unknown>;
  @Column(jsonColumn({})) support!: Record<string, unknown>;
  @Column(jsonColumn({})) pluginMetadata!: MarketplaceArtifactMetadata | Record<string, never>;
  @Column({ type: 'varchar', default: 'draft' }) status!: MarketplaceListingStatus;
  @CreateDateColumn() createdAt!: Date;
  @Column(NULLABLE_TIMESTAMP_COLUMN) publishedAt!: Date | null;
}

@Entity('marketplace_seller_account')
export class MarketplaceSellerAccountEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid', { unique: true }) tenantId!: string;
  @Column({ nullable: true, unique: true }) providerAccountId!: string | null;
  @Column({ length: 2 }) country!: string;
  @Column({ type: 'varchar', default: 'pending' }) onboardingStatus!: 'pending' | 'enabled' | 'restricted' | 'disabled';
  @Column(jsonColumn([])) capabilities!: string[];
  @Column({ nullable: true }) termsVersion!: string | null;
  @Column(NULLABLE_TIMESTAMP_COLUMN) termsAcceptedAt!: Date | null;
  @UpdateDateColumn() updatedAt!: Date;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('marketplace_fee_policy')
@Index(['code', 'version'], { unique: true })
export class MarketplaceFeePolicyEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() code!: string;
  @Column({ type: 'integer' }) version!: number;
  @Column({ type: 'integer' }) basisPoints!: number;
  @Column({ type: 'integer', default: 0 }) minimumMinor!: number;
  @Column(TIMESTAMP_COLUMN) effectiveAt!: Date;
  @Column({ default: true }) active!: boolean;
}

@Entity('marketplace_order')
@Index(['buyerTenantId', 'idempotencyKey'], { unique: true })
export class MarketplaceOrderEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') buyerTenantId!: string;
  @Column('uuid') sellerTenantId!: string;
  @Column('uuid') listingVersionId!: string;
  @Column() idempotencyKey!: string;
  @Column({ type: 'varchar' }) status!: MarketplaceOrderStatus;
  @Column({ type: 'integer' }) grossMinor!: number;
  @Column({ type: 'integer' }) platformFeeMinor!: number;
  @Column({ type: 'integer' }) sellerPayableMinor!: number;
  @Column({ length: 3 }) currency!: string;
  @Column(jsonColumn({})) commercialSnapshot!: Record<string, unknown>;
  @Column({ nullable: true }) providerCheckoutId!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}

@Entity('marketplace_payment')
export class MarketplacePaymentEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') orderId!: string;
  @Column({ unique: true }) providerPaymentId!: string;
  @Column({ type: 'varchar' }) status!: 'succeeded' | 'refunded' | 'disputed';
  @Column({ type: 'integer', default: 0 }) processorFeeMinor!: number;
  @Column(TIMESTAMP_COLUMN) providerCreatedAt!: Date;
  @CreateDateColumn() createdAt!: Date;
}

@Entity('marketplace_ledger_entry')
@Index(['transactionId', 'account', 'direction'], { unique: true })
export class MarketplaceLedgerEntryEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column() transactionId!: string;
  @Column('uuid') orderId!: string;
  @Column() account!: string;
  @Column({ type: 'varchar' }) direction!: 'debit' | 'credit';
  @Column({ type: 'integer' }) amountMinor!: number;
  @Column({ length: 3 }) currency!: string;
  @Column({ type: 'varchar' }) kind!: 'sale' | 'refund' | 'dispute' | 'payout';
  @CreateDateColumn() createdAt!: Date;
}

@Entity('marketplace_purchase_entitlement')
@Index(['buyerTenantId', 'listingVersionId'])
export class MarketplacePurchaseEntitlementEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') buyerTenantId!: string;
  @Column('uuid') listingVersionId!: string;
  @Column('uuid') orderId!: string;
  @Column('uuid') paymentId!: string;
  @Column({ type: 'varchar', default: 'active' }) status!: 'active' | 'suspended' | 'revoked';
  @Column({ nullable: true }) reason!: string | null;
  @CreateDateColumn() grantedAt!: Date;
  @Column(NULLABLE_TIMESTAMP_COLUMN) revokedAt!: Date | null;
}

@Entity('marketplace_payout')
@Index(['sellerTenantId', 'idempotencyKey'], { unique: true })
export class MarketplacePayoutEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') sellerTenantId!: string;
  @Column() idempotencyKey!: string;
  @Column({ type: 'integer' }) amountMinor!: number;
  @Column({ length: 3 }) currency!: string;
  @Column({ type: 'varchar', default: 'pending' }) status!: 'pending' | 'paid' | 'failed';
  @Column({ nullable: true }) providerPayoutId!: string | null;
  @Column({ nullable: true }) failureCode!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}

@Entity('marketplace_moderation_case')
export class MarketplaceModerationCaseEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') listingVersionId!: string;
  @Column('uuid', { nullable: true }) reporterTenantId!: string | null;
  @Column() reasonCode!: string;
  @Column({ type: 'text', nullable: true }) details!: string | null;
  @Column({ type: 'varchar', default: 'open' }) status!: 'open' | 'actioned' | 'dismissed' | 'appealed';
  @Column({ nullable: true }) decision!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
