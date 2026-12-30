import { InitialApiSchema1730000000000 } from './migrations/1730000000000-InitialApiSchema';
import { CloudAutomationSchema1730000001000 } from './migrations/1730000001000-CloudAutomationSchema';
import { CloudExecutionSchema1730000001100 } from './migrations/1730000001100-CloudExecutionSchema';
import { CloudTenancyBilling1730000001200 } from './migrations/1730000001200-CloudTenancyBilling';
import { PaidMarketplaceSchema1730000001300 } from './migrations/1730000001300-PaidMarketplaceSchema';
import { CloudIntegrityAndCallbacks1730000001400 } from './migrations/1730000001400-CloudIntegrityAndCallbacks';
import { BillingUsageMeterExport1730000001500 } from './migrations/1730000001500-BillingUsageMeterExport';
import { CloudDataLifecycle1730000001600 } from './migrations/1730000001600-CloudDataLifecycle';
import { GitMarketplaceDelivery1730000001700 } from './migrations/1730000001700-GitMarketplaceDelivery';
import { UserMemorySchema1730000001800 } from './migrations/1730000001800-UserMemorySchema';
import { NativePluginMarketplace1730000001900 } from './migrations/1730000001900-NativePluginMarketplace';
import { ToolMarketplaceArtifacts1730000002000 } from './migrations/1730000002000-ToolMarketplaceArtifacts';
import { UserPreferencesRevision1730000002100 } from './migrations/1730000002100-UserPreferencesRevision';
import { CloudTaskMirror1730000002200 } from './migrations/1730000002200-CloudTaskMirror';
import { CloudHarnessExecutionState1730000002300 } from './migrations/1730000002300-CloudHarnessExecutionState';
import { CloudProjectSharing1730000002400 } from './migrations/1730000002400-CloudProjectSharing';
import { DesktopSignIn1730000002500 } from './migrations/1730000002500-DesktopSignIn';
import { CloudSecretVaultJournal1730000002600 } from './migrations/1730000002600-CloudSecretVaultJournal';

import { ManagedProjectSecrets1730000002700 } from './migrations/1730000002700-ManagedProjectSecrets';

import { CloudAppRevisions1730000002800 } from './migrations/1730000002800-CloudAppRevisions';

import { CloudAppActivation1730000002900 } from './migrations/1730000002900-CloudAppActivation';

import { CloudAppModuleSharing1730000003000 } from './migrations/1730000003000-CloudAppModuleSharing';
import { OrganizationBilling1730000003100 } from './migrations/1730000003100-OrganizationBilling';
import { PapersSchema1730000003200 } from './migrations/1730000003200-PapersSchema';
import { PapersLocaleSupport1730000003300 } from './migrations/1730000003300-PapersLocaleSupport';

export const API_MIGRATIONS = [
  InitialApiSchema1730000000000,
  CloudAutomationSchema1730000001000,
  CloudExecutionSchema1730000001100,
  CloudTenancyBilling1730000001200,
  PaidMarketplaceSchema1730000001300,
  CloudIntegrityAndCallbacks1730000001400,
  BillingUsageMeterExport1730000001500,
  CloudDataLifecycle1730000001600,
  GitMarketplaceDelivery1730000001700,
  UserMemorySchema1730000001800,
  NativePluginMarketplace1730000001900,
  ToolMarketplaceArtifacts1730000002000,
  UserPreferencesRevision1730000002100,
  CloudTaskMirror1730000002200,
  CloudHarnessExecutionState1730000002300,
  CloudProjectSharing1730000002400,
  DesktopSignIn1730000002500,
  CloudSecretVaultJournal1730000002600,
  ManagedProjectSecrets1730000002700,
  CloudAppRevisions1730000002800,
  CloudAppActivation1730000002900,
  CloudAppModuleSharing1730000003000,
  OrganizationBilling1730000003100,
  PapersSchema1730000003200,
  PapersLocaleSupport1730000003300,
];
