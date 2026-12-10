/**
 * The department table (codes and roles), with no server imports, so browser code such as the report
 * workbook builder can use it too. department-access.ts re-exports it.
 */

/**
 * Which department codes (including the historical aliases found in the data) and which
 * role codes belong to each department. Administrators always pass every check.
 */
export const DEPARTMENT_ACCESS = {
  PROGRAMMING: {
    codes: ['PROGRAMMING', 'PROGRAM', 'PROGRAMMER'],
    roles: ['PROGRAMMING_INCHARGE', 'PROGRAMMER', 'PRODUCTION_MANAGER'],
  },
  STORE: {
    codes: ['STORE', 'FABRIC_STORE', 'FABRIC STORE', 'FABRIC-STORE'],
    roles: ['FABRIC_STORE', 'STORE_MANAGER', 'STORE_OPERATOR', 'STORE_INCHARGE', 'FABRIC_STORE_INCHARGE'],
  },
  DYEING: {
    codes: ['DYEING'],
    roles: ['DYEING_INCHARGE', 'DYEING_OPERATOR'],
  },
  QC1: {
    codes: ['QC1', 'DYEING_QC'],
    roles: ['QC1_INSPECTOR'],
  },
  EMBROIDERY: {
    codes: ['EMBROIDERY', 'EMB'],
    roles: ['EMBROIDERY_INCHARGE', 'EMBROIDERY_OPERATOR'],
  },
  THREAD_CUTTING: {
    codes: ['THREAD_CUTTING', 'THREAD CUTTING', 'THREAD-CUTTING', 'CUTTING'],
    roles: ['THREAD_CUTTING_INCHARGE', 'THREAD_CUTTER', 'CUTTING_INCHARGE'],
  },
  QC2: {
    codes: ['QC2'],
    roles: ['QC2_INSPECTOR'],
  },
  WASHING: {
    codes: ['WASHING'],
    roles: ['WASHING_INCHARGE', 'WASHING_OPERATOR'],
  },
  QC3: {
    codes: ['QC3', 'QCWASHING', 'QC_WASHING', 'WASHING_QC', 'QC WASHING'],
    roles: ['QC3_INSPECTOR', 'QCWASHING_INSPECTOR'],
  },
  RECUTTING: {
    codes: ['RECUTTING', 'RE-CUTTING', 'RE_CUTTING'],
    roles: ['RECUTTING_SUPERVISOR', 'RECUTTING_OPERATOR', 'RECUTTING_INCHARGE'],
  },
  STITCHING: {
    codes: ['STITCHING', 'STITCH', 'ASSEMBLY'],
    roles: ['STITCHING_SUPERVISOR', 'STITCHING_OPERATOR', 'STITCHING_INCHARGE'],
  },
  FINISHING: {
    codes: ['FINISHING'],
    roles: ['FINISHING_SUPERVISOR', 'FINISHING_OPERATOR', 'FINISHING_INCHARGE'],
  },
  STEAM_PRESS: {
    codes: ['STEAM_PRESS', 'STEAMPRESS', 'STEAM PRESS', 'STEAM-PRESS'],
    roles: ['STEAM_PRESS_SUPERVISOR', 'STEAM_PRESS_OPERATOR', 'STEAM_PRESS_INCHARGE'],
  },
  FINAL_CHECK: {
    codes: ['FINAL_CHECK', 'FINAL CHECK', 'FINAL_QC', 'FINAL-CHECK'],
    roles: ['FINAL_CHECK_INSPECTOR', 'FINAL_CHECK_SUPERVISOR', 'FINAL_QC_INSPECTOR'],
  },
  // Inventory includes Packing (a module of Inventory, not a department). The PACKING codes and roles
  // are the earlier "Packing & Inventory" department's, moved to INVENTORY by
  // manual-migrations/20261026_inventory_department.sql; they stay recognised for rows not yet moved.
  INVENTORY: {
    codes: ['INVENTORY', 'PACKING', 'PACK', 'FOLDING', 'FINISHED_GOODS'],
    roles: [
      'INVENTORY_SUPERVISOR',
      'INVENTORY_OPERATOR',
      'INVENTORY_INCHARGE',
      'PACKING_SUPERVISOR',
      'PACKING_OPERATOR',
      'PACKING_INCHARGE',
      'STORE_SUPERVISOR',
    ],
  },
} as const;

export type DepartmentKey = keyof typeof DEPARTMENT_ACCESS;
