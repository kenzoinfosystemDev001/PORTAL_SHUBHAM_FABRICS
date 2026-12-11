/**
 * The ordered list of what "Wipe All Data" deletes. Each group runs in its own short database transaction, in this
 * order, so a restrict foreign key can never be violated by deleting a parent before its children.
 *
 * Users and departments are not deleted; `seedCoreAccounts` re-creates the core departments and accounts.
 * Business audit logs (AuditLog) are deleted as approved. WipeSecurityEvent, WipeProtectionConfig and WipeJob
 * are never listed here.
 *
 * Special entries (not Prisma model names):
 *   challanGenealogy  clears Challan.parentChallanId before challans are deleted (self-relation)
 *   seedCoreAccounts  re-creates the core departments and station accounts
 *
 * wipe-plan.test.mjs checks this order against prisma/schema.prisma, so a schema change that would break the
 * wipe fails the test instead of failing in production.
 */
export const WIPE_PLAN = [
  {
    label: 'Fabric store receipts and QC',
    tables: ['materialReceiptItem', 'materialReceipt', 'fabricQCInspection'],
  },
  {
    label: 'Recuts, defects and rework',
    tables: ['recutRequest', 'reworkTransaction', 'defectLog', 'defectRecord'],
  },
  {
    label: 'Packing cartons and bundles',
    tables: ['dispatchCarton', 'cartonBundle', 'carton', 'bundle'],
  },
  {
    label: 'Quality and production records',
    tables: ['qualityInspectionParameter', 'qualityInspection', 'productionTransaction', 'stockLedgerEntry'],
  },
  {
    label: 'Deadline alerts',
    tables: ['deadlineAlertDismissal', 'deadlineAlert'],
  },
  {
    label: 'Fabric store stock',
    tables: ['fabricStockLedger', 'fabricStoreRoll', 'fabricRoll', 'fabricBatch'],
  },
  {
    label: 'Dyeing orders and department work',
    // Stitched output records reference their work item and program, so they are deleted first.
    tables: ['stitchedOutputRecord', 'departmentWorkItem', 'dyeingOrder'],
  },
  {
    label: 'Challans',
    tables: ['challanGenealogy', 'challanItem', 'challanEvent', 'challan'],
  },
  {
    label: 'Production sheets and specifications',
    tables: [
      'programRouteStep',
      'programRoute',
      'programBOM',
      'programSpecification',
      'programSize',
      'programColour',
      'programFabric',
      'program',
    ],
  },
  {
    label: 'Attachments and audit logs',
    tables: ['attachment', 'auditLog'],
  },
  {
    label: 'Core departments and accounts',
    tables: ['seedCoreAccounts'],
  },
];

export const SPECIAL_PLAN_ENTRIES = ['challanGenealogy', 'seedCoreAccounts'];

/** Number of database transactions the wipe runs (one per group). */
export const WIPE_STEP_COUNT = WIPE_PLAN.length;
