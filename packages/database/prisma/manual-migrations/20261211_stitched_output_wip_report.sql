-- READ-ONLY report (SELECT only). Lists Stitching lines that still need an actual stitched PCS entry before they can
-- be transferred to Finishing after the stitched-output rollout, and the legacy Finishing lines recorded in metres.
-- Changes nothing. Run it in a read-only session (e.g. PGOPTIONS='-c default_transaction_read_only=on').
--
-- Open = any of the app's open work statuses (lib/work-items.mjs OPEN_WORK_STATUSES): AWAITING_RECEIPT, RECEIVED,
-- IN_PROGRESS, COMPLETED, READY_FOR_TRANSFER, PARTIALLY_TRANSFERRED. COMPLETED is open: it means "ready to send",
-- not "sent". Only TRANSFERRED lines are finished with; they keep their history and are not listed.
--
-- A Stitching line "needs PCS entry" when it is open and has no stitched PCS recorded yet (stitchedPieces = 0).
-- "needsEntry" says when: now (received) or after receipt (AWAITING_RECEIPT).

SELECT
  w."itemNumber",
  c."challanNumber" AS "inboundChallanNumber",
  w."uom"                    AS "cutUnit",
  w."expectedQuantity"       AS "expectedCut",
  w."receivedQuantity"       AS "receivedCut",
  w."processedQuantity"      AS "processedCut",
  w."transferredQuantity"    AS "transferredCut",
  w."heldQuantity"           AS "heldCut",
  w."stitchedPieces"         AS "stitchedPcs",
  w."stitchedSentPieces"     AS "stitchedSentPcs",
  w."status",
  CASE WHEN w."status" = 'AWAITING_RECEIPT' THEN 'after receipt' ELSE 'now' END AS "needsEntry",
  w."garmentCategory",
  w."styleRef",
  p."programNumber"
FROM "DepartmentWorkItem" w
JOIN "Program" p ON p.id = w."programId"
JOIN "Challan" c ON c.id = w."inboundChallanId"
WHERE w."departmentCode" = 'STITCHING'
  AND w."status" IN ('AWAITING_RECEIPT', 'RECEIVED', 'IN_PROGRESS', 'COMPLETED', 'READY_FOR_TRANSFER', 'PARTIALLY_TRANSFERRED')
  AND w."stitchedPieces" = 0
ORDER BY p."programNumber", w."itemNumber";

-- Summary counts for the same population (read-only):
SELECT w."uom" AS "cutUnit", w."status", COUNT(*) AS "lines", SUM(COALESCE(w."receivedQuantity", w."expectedQuantity")) AS "cutQuantity"
FROM "DepartmentWorkItem" w
WHERE w."departmentCode" = 'STITCHING'
  AND w."status" IN ('AWAITING_RECEIPT', 'RECEIVED', 'IN_PROGRESS', 'COMPLETED', 'READY_FOR_TRANSFER', 'PARTIALLY_TRANSFERRED')
  AND w."stitchedPieces" = 0
GROUP BY w."uom", w."status"
ORDER BY 1, 2;

-- Legacy Finishing lines: recorded in a unit other than PCS and still open (received, or still to be received, on
-- historical Stitching -> Finishing challans sent in MTR). They complete in that unit, unconverted, under the legacy
-- metre exception (decision 8.1 option a); "legacyEligible" is the same provenance test the app applies
-- (the incoming challan line is a STITCHING_TO_FINISHING line in the same non-PCS unit).
SELECT
  w."itemNumber",
  c."challanNumber" AS "inboundChallanNumber",
  c."challanType"   AS "inboundChallanType",
  w."uom",
  w."expectedQuantity",
  w."receivedQuantity",
  w."processedQuantity",
  w."transferredQuantity",
  w."heldQuantity",
  w."status",
  (c."challanType" = 'STITCHING_TO_FINISHING' AND upper(ci."uom") = upper(w."uom")) AS "legacyEligible",
  w."garmentCategory",
  w."styleRef",
  p."programNumber"
FROM "DepartmentWorkItem" w
JOIN "Program" p ON p.id = w."programId"
JOIN "Challan" c ON c.id = w."inboundChallanId"
LEFT JOIN "ChallanItem" ci ON ci.id = w."inboundChallanItemId"
WHERE w."departmentCode" = 'FINISHING'
  AND upper(w."uom") <> 'PCS'
  AND w."status" <> 'TRANSFERRED'
ORDER BY p."programNumber", w."itemNumber";

-- Steam Press lines recorded in a unit other than PCS (informational: Steam Press has no PCS-only rule, so these
-- still move; they are left out of the garment-wise PCS totals on screen and named separately).
SELECT w."uom", w."status", COUNT(*) AS "lines", SUM(COALESCE(w."receivedQuantity", w."expectedQuantity")) AS "quantity"
FROM "DepartmentWorkItem" w
WHERE w."departmentCode" = 'STEAM_PRESS'
  AND upper(w."uom") <> 'PCS'
  AND w."status" <> 'TRANSFERRED'
GROUP BY w."uom", w."status"
ORDER BY 1, 2;
