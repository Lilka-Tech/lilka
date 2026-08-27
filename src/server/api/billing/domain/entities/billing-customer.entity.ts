import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
@Entity('billing_customer')
export class BillingCustomerEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ unique: true }) tenantId!: string;
  @Column({ unique: true, nullable: true }) providerCustomerId!: string | null;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
