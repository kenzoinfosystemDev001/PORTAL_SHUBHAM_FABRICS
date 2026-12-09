# Excel Export Field Mapping

Generated from `frontend/src/lib/reports/report-fields.mjs`. The coverage test (`report-fields.test.mjs`) checks every scalar field of each model against schema.prisma, so a schema field cannot be missing here without a reason.

All scalar fields are exported as stored. Relations are shown as names or numbers in the derived columns of each sheet (for example Created By, Parent Challan No), and their IDs are exported too.

## Challan -> sheet "Challan Summary"

| Schema field | Column header | Kind |
|---|---|---|
| Challan.id | Challan ID | text |
| Challan.challanNumber | Challan No | text |
| Challan.challanType | Challan Type | text |
| Challan.programId | Production Sheet ID | text |
| Challan.parentChallanId | Parent Challan ID | text |
| Challan.fromDepartment | From Department | text |
| Challan.toDepartment | To Department | text |
| Challan.status | Status | text |
| Challan.priority | Priority | text |
| Challan.createdAt | Challan Date (Created At) | date |
| Challan.issuedDate | Issued Date | date |
| Challan.receivedDate | Received Date | date |
| Challan.completedDate | Completed Date | date |
| Challan.updatedAt | Updated At | date |
| Challan.createdById | Created By ID | text |
| Challan.issuedById | Issued By ID | text |
| Challan.receivedById | Received By ID | text |
| Challan.approvedById | Approved By ID | text |
| Challan.inchargeName | Incharge (as typed) | text |
| Challan.remarks | Remarks | wrap |
| Challan.fabricIn | Fabric In | qty |
| Challan.fabricOut | Fabric Out | qty |
| Challan.fabricUnit | Fabric Unit | text |
| Challan.defectivePieces | Defective Quantity | qty |
| Challan.defectiveUnit | Defective Unit | text |
| Challan.defectiveShelfLocation | Defective Shelf Location | text |
| Challan.defectReason | Defect Reason | wrap |
| Challan.detectedFromChallanId | Detected From Challan ID | text |
| Challan.detectedFromDepartment | Detected From Department | text |

## ChallanItem -> sheet "Challan Item Details"

| Schema field | Column header | Kind |
|---|---|---|
| ChallanItem.id | Item ID | text |
| ChallanItem.challanId | Challan ID | text |
| ChallanItem.itemDescription | Item Description | wrap |
| ChallanItem.fabricCode | Fabric Code | text |
| ChallanItem.colour | Colour | text |
| ChallanItem.shade | Shade | text |
| ChallanItem.requiredColour | Required Colour | text |
| ChallanItem.requiredQuantity | Required Quantity | quantity |
| ChallanItem.fabricProcessingStatus | Dyed / Undyed | text |
| ChallanItem.garmentCategory | Garment Category | text |
| ChallanItem.styleRef | Style Ref | text |
| ChallanItem.size | Size | text |
| ChallanItem.unitType | Unit Type | text |
| ChallanItem.rollNumber | Roll No | text |
| ChallanItem.lotNumber | Lot No | text |
| ChallanItem.bundleNumber | Bundle No | text |
| ChallanItem.barcode | Barcode | text |
| ChallanItem.quantity | Quantity | quantity |
| ChallanItem.uom | UOM (Quantity Unit) | text |
| ChallanItem.grossWeightKg | Gross Weight (kg) | qty |
| ChallanItem.netWeightKg | Net Weight (kg) | qty |
| ChallanItem.average | Average | qty |
| ChallanItem.averageUnit | Average Unit | text |
| ChallanItem.unitQuantity | Unit Quantity | qty |
| ChallanItem.unitQuantityUom | Unit Quantity UOM | text |
| ChallanItem.outwardAverage | Outward Average | qty |
| ChallanItem.outwardPcs | Outward PCS | int |
| ChallanItem.width | Width | text |
| ChallanItem.remarks | Line Remarks | wrap |
| ChallanItem.sourceLotId | Source Lot ID | text |
| ChallanItem.sourceRollId | Source Roll ID | text |
| ChallanItem.sourceBundleId | Source Bundle ID | text |
| ChallanItem.programId | Production Sheet ID (line) | text |
| ChallanItem.sourceChallanItemId | Source Challan Item ID | text |
| ChallanItem.createdAt | Line Created At | date |

## Program -> sheet "Production Sheet Summary"

| Schema field | Column header | Kind |
|---|---|---|
| Program.id | Production Sheet ID | text |
| Program.programNumber | Production Sheet No | text |
| Program.programSerialNo | Serial No | text |
| Program.designNumber | Design No | text |
| Program.programDate | Creation Date (Program Date) | date |
| Program.startDate | Start Date | date |
| Program.deliveryDate | Delivery Date | date |
| Program.productionDesignDate | Production Design Date | date |
| Program.productionEndDate | Production End Date | date |
| Program.approvedAt | Approved At | date |
| Program.status | Status | text |
| Program.priority | Priority | text |
| Program.clientPriority | Client Priority | text |
| Program.buyerName | Buyer Name | text |
| Program.clientName | Client Name | text |
| Program.orderNumber | Order No | text |
| Program.designName | Design Name | text |
| Program.styleCode | Style Code | text |
| Program.productCategory | Product Category | text |
| Program.mainStyle | Main Style | text |
| Program.subStyle | Sub Style | text |
| Program.pattern | Pattern | text |
| Program.baseDesignType | Base Design Type | text |
| Program.wilcomDesignNumber | Wilcom Design No | text |
| Program.embroideryDesign | Embroidery Design | text |
| Program.embroideryDesignSize | Embroidery Design Size | text |
| Program.fabricName | Fabric Name | wrap |
| Program.fabricType | Fabric Type | text |
| Program.fabricWidth | Fabric Width | text |
| Program.fabricWidthInches | Fabric Width (inches) | qty |
| Program.fabricColor | Fabric Colour | text |
| Program.fabricColorAvailable | Fabric Colour Available | text |
| Program.fabricAverage | Fabric Average | qty |
| Program.fabricAverageType | Fabric Average Type | text |
| Program.fabricAverageMeasurement | Fabric Average Measurement | text |
| Program.fabricDyeingRequired | Dyeing Required | bool |
| Program.fabricIssuedToDyeing | Fabric Issued To Dyeing | qty |
| Program.fabricSentToDyeing | Fabric Sent To Dyeing | qty |
| Program.targetQuantity | Target Quantity | int |
| Program.colorQuantity | Colour Quantity | int |
| Program.quantityMeasurement | Quantity Measurement | text |
| Program.specialMaterial | Special Material | wrap |
| Program.specialMaterialQuantity | Special Material Quantity | text |
| Program.piecesRejection | Pieces Rejected | int |
| Program.rejectionReason | Rejection Reason | wrap |
| Program.remarks | Remarks | wrap |
| Program.comments | Comments | wrap |
| Program.customerId | Customer ID | text |
| Program.designId | Design ID | text |
| Program.createdById | Created By ID | text |
| Program.approvedById | Approved By ID | text |
| Program.createdAt | Created At | date |
| Program.updatedAt | Updated At | date |
| Program.metadataJson | (not a column) | omitted: Component data (TOP/BOTTOM/DUPATTA sub-styles, grid, notes) is written row by row in Production Sheet Details. |
| Program.baseDesignPhoto | (not a column) | omitted: Image reference; the workbook shows "Base design photo attached" instead. |
| Program.wilcomDesignPhoto | (not a column) | omitted: Image reference; the workbook shows "Wilcom design photo attached" instead. |

## ProgramFabric -> sheet "PS Fabrics"

| Schema field | Column header | Kind |
|---|---|---|
| ProgramFabric.id | Fabric Row ID | text |
| ProgramFabric.programId | Production Sheet ID | text |
| ProgramFabric.fabricId | Fabric ID | text |
| ProgramFabric.fabricCode | Fabric Code | text |
| ProgramFabric.fabricName | Fabric Name | wrap |
| ProgramFabric.composition | Composition | wrap |
| ProgramFabric.widthInInches | Width (inches) | qty |
| ProgramFabric.gsm | GSM | qty |
| ProgramFabric.colourId | Colour ID | text |
| ProgramFabric.colour | Colour | text |
| ProgramFabric.shade | Shade | text |
| ProgramFabric.requiredQuantity | Required Quantity | qty |
| ProgramFabric.uom | UOM | text |
| ProgramFabric.tolerancePercentage | Tolerance % | qty |
| ProgramFabric.wastagePercentage | Wastage % | qty |
| ProgramFabric.createdAt | Created At | date |

## ProgramColour -> sheet "PS Colours"

| Schema field | Column header | Kind |
|---|---|---|
| ProgramColour.id | Colour Row ID | text |
| ProgramColour.programId | Production Sheet ID | text |
| ProgramColour.colourId | Colour ID | text |
| ProgramColour.colorCode | Colour Code | text |
| ProgramColour.colorName | Colour Name | text |
| ProgramColour.shade | Shade | text |
| ProgramColour.targetQuantity | Target Quantity | int |
| ProgramColour.createdAt | Created At | date |

## ProgramSize -> sheet "PS Sizes"

| Schema field | Column header | Kind |
|---|---|---|
| ProgramSize.id | Size Row ID | text |
| ProgramSize.programId | Production Sheet ID | text |
| ProgramSize.sizeId | Size ID | text |
| ProgramSize.size | Size | text |
| ProgramSize.targetQuantity | Target Quantity | int |
| ProgramSize.createdAt | Created At | date |

## ProgramSpecification -> sheet "PS Measurements"

| Schema field | Column header | Kind |
|---|---|---|
| ProgramSpecification.id | Measurement Row ID | text |
| ProgramSpecification.programId | Production Sheet ID | text |
| ProgramSpecification.sizeId | Size ID | text |
| ProgramSpecification.size | Size | text |
| ProgramSpecification.length | Length | qty |
| ProgramSpecification.chest | Chest | qty |
| ProgramSpecification.waist | Waist | qty |
| ProgramSpecification.shoulder | Shoulder | qty |
| ProgramSpecification.sleeveLength | Sleeve Length | qty |
| ProgramSpecification.armhole | Armhole | qty |
| ProgramSpecification.neck | Neck | qty |
| ProgramSpecification.bottom | Bottom | qty |
| ProgramSpecification.otherSpecs | Other Measurements (JSON) | wrap |
| ProgramSpecification.toleranceMm | Tolerance (mm) | qty |
| ProgramSpecification.createdAt | Created At | date |

## ProgramBOM -> sheet "PS BOM"

| Schema field | Column header | Kind |
|---|---|---|
| ProgramBOM.id | BOM Row ID | text |
| ProgramBOM.programId | Production Sheet ID | text |
| ProgramBOM.itemId | Item ID | text |
| ProgramBOM.itemCode | Item Code | text |
| ProgramBOM.itemName | Item Name | wrap |
| ProgramBOM.category | Category | text |
| ProgramBOM.requiredQuantityPerPiece | Required Quantity per Piece | qty |
| ProgramBOM.uom | UOM | text |
| ProgramBOM.wastagePercentage | Wastage % | qty |
| ProgramBOM.totalRequiredQuantity | Total Required Quantity | qty |
| ProgramBOM.supplierId | Supplier ID | text |
| ProgramBOM.createdAt | Created At | date |

## ProgramRouteStep -> sheet "PS Route Steps"

| Schema field | Column header | Kind |
|---|---|---|
| ProgramRouteStep.id | Route Step ID | text |
| ProgramRouteStep.programRouteId | Route ID | text |
| ProgramRouteStep.sequenceOrder | Sequence | int |
| ProgramRouteStep.departmentCode | Department | text |
| ProgramRouteStep.operationId | Operation ID | text |
| ProgramRouteStep.isMandatory | Mandatory | bool |
| ProgramRouteStep.requiresQCGate | QC Gate | bool |
| ProgramRouteStep.expectedDurationMinutes | Expected Duration (min) | qty |
| ProgramRouteStep.inputType | Input Type | text |
| ProgramRouteStep.outputType | Output Type | text |
| ProgramRouteStep.reworkAllowed | Rework Allowed | bool |
| ProgramRouteStep.skipAllowed | Skip Allowed | bool |
| ProgramRouteStep.isParallel | Parallel | bool |
| ProgramRouteStep.createdAt | Created At | date |

## QualityInspection -> sheet "QC Inspections"

| Schema field | Column header | Kind |
|---|---|---|
| QualityInspection.id | Inspection ID | text |
| QualityInspection.challanId | Challan ID | text |
| QualityInspection.programId | Production Sheet ID | text |
| QualityInspection.departmentCode | Department | text |
| QualityInspection.inspectorId | Inspector ID | text |
| QualityInspection.sampleSize | Sample Size | int |
| QualityInspection.status | Inspection Status | text |
| QualityInspection.notes | Inspection Notes | wrap |
| QualityInspection.inspectedAt | Inspected At | date |

## QualityInspectionParameter -> sheet "QC Parameters"

| Schema field | Column header | Kind |
|---|---|---|
| QualityInspectionParameter.id | Parameter ID | text |
| QualityInspectionParameter.inspectionId | Inspection ID | text |
| QualityInspectionParameter.parameterName | Parameter | text |
| QualityInspectionParameter.expectedValue | Expected | text |
| QualityInspectionParameter.measuredValue | Measured | text |
| QualityInspectionParameter.tolerance | Tolerance | text |
| QualityInspectionParameter.uom | UOM | text |
| QualityInspectionParameter.status | Result | text |
| QualityInspectionParameter.comments | Comments | wrap |
| QualityInspectionParameter.createdAt | Created At | date |

## DefectRecord -> sheet "Defects"

| Schema field | Column header | Kind |
|---|---|---|
| DefectRecord.id | Defect ID | text |
| DefectRecord.defectCode | Defect Code | text |
| DefectRecord.challanId | Challan ID | text |
| DefectRecord.programId | Production Sheet ID | text |
| DefectRecord.departmentCode | Department | text |
| DefectRecord.bundleId | Bundle ID | text |
| DefectRecord.itemDescription | Item Description | wrap |
| DefectRecord.severity | Severity | text |
| DefectRecord.quantity | Quantity | quantity |
| DefectRecord.uom | UOM | text |
| DefectRecord.reason | Reason | wrap |
| DefectRecord.detectedById | Detected By ID | text |
| DefectRecord.status | Defect Status | text |
| DefectRecord.resolutionNotes | Resolution Notes | wrap |
| DefectRecord.resolvedAt | Resolved At | date |
| DefectRecord.createdAt | Created At | date |
| DefectRecord.updatedAt | Updated At | date |

## DyeingOrder -> sheet "Dyeing Orders"

| Schema field | Column header | Kind |
|---|---|---|
| DyeingOrder.id | Dyeing Order ID | text |
| DyeingOrder.orderNumber | Dyeing Order No | text |
| DyeingOrder.programId | Production Sheet ID | text |
| DyeingOrder.inboundChallanId | Inbound Challan ID | text |
| DyeingOrder.inboundChallanItemId | Inbound Challan Item ID | text |
| DyeingOrder.origin | Origin | text |
| DyeingOrder.reworkChallanItemId | Rework Challan Item ID | text |
| DyeingOrder.reworkReason | Rework Reason | wrap |
| DyeingOrder.status | Status | text |
| DyeingOrder.priority | Priority | text |
| DyeingOrder.fabricName | Fabric Name | wrap |
| DyeingOrder.fabricType | Fabric Type | text |
| DyeingOrder.targetColor | Target Colour | text |
| DyeingOrder.dyedColor | Dyed Colour | text |
| DyeingOrder.colorCode | Colour Code | text |
| DyeingOrder.requiredQuantity | Required Quantity | qty |
| DyeingOrder.dyedQuantity | Dyed Quantity | qty |
| DyeingOrder.undyedQuantity | Undyed Quantity | qty |
| DyeingOrder.readyForQc1Quantity | Ready For QC1 | qty |
| DyeingOrder.sentToQc1Quantity | Sent To QC1 | qty |
| DyeingOrder.heldQuantity | Held Quantity | qty |
| DyeingOrder.uom | UOM | text |
| DyeingOrder.receivedQuantity | Received Quantity | qty |
| DyeingOrder.receivedUnitQuantity | Received Unit Quantity | qty |
| DyeingOrder.receivedUnitQuantityUom | Received Unit Quantity UOM | text |
| DyeingOrder.receivedAt | Received At | date |
| DyeingOrder.receivedById | Received By ID | text |
| DyeingOrder.receiptRemarks | Receipt Remarks | wrap |
| DyeingOrder.expectedCompletionDate | Expected Completion | date |
| DyeingOrder.colorMismatch | Colour Mismatch | bool |
| DyeingOrder.colorReviewNote | Colour Review Note | wrap |
| DyeingOrder.colorReviewedById | Colour Reviewed By ID | text |
| DyeingOrder.colorReviewedAt | Colour Reviewed At | date |
| DyeingOrder.inchargeId | Incharge ID | text |
| DyeingOrder.inchargeName | Incharge | text |
| DyeingOrder.batchNumber | Batch No | text |
| DyeingOrder.machineNumber | Machine No | text |
| DyeingOrder.processRemarks | Process Remarks | wrap |
| DyeingOrder.qc1ChallanId | QC1 Challan ID | text |
| DyeingOrder.startedAt | Started At | date |
| DyeingOrder.completedAt | Completed At | date |
| DyeingOrder.sentToQc1At | Sent To QC1 At | date |
| DyeingOrder.createdAt | Created At | date |
| DyeingOrder.updatedAt | Updated At | date |

## DepartmentWorkItem -> sheet "Department Work Items"

| Schema field | Column header | Kind |
|---|---|---|
| DepartmentWorkItem.id | Work Item ID | text |
| DepartmentWorkItem.departmentCode | Department | text |
| DepartmentWorkItem.itemNumber | Work Item No | text |
| DepartmentWorkItem.programId | Production Sheet ID | text |
| DepartmentWorkItem.inboundChallanId | Inbound Challan ID | text |
| DepartmentWorkItem.inboundChallanItemId | Inbound Challan Item ID | text |
| DepartmentWorkItem.sourceDepartment | Sent By Department | text |
| DepartmentWorkItem.origin | Origin | text |
| DepartmentWorkItem.reworkSourceItemId | Rework Source Item ID | text |
| DepartmentWorkItem.reworkReason | Rework Reason | wrap |
| DepartmentWorkItem.fabricName | Fabric Name | wrap |
| DepartmentWorkItem.colour | Colour | text |
| DepartmentWorkItem.fabricProcessingStatus | Dyed / Undyed | text |
| DepartmentWorkItem.fabricStatusSource | Dyed / Undyed Source | text |
| DepartmentWorkItem.status | Status | text |
| DepartmentWorkItem.priority | Priority | text |
| DepartmentWorkItem.uom | UOM | text |
| DepartmentWorkItem.expectedQuantity | Expected Quantity | qty |
| DepartmentWorkItem.receivedQuantity | Received Quantity | qty |
| DepartmentWorkItem.receivedUnitQuantity | Received Unit Quantity | qty |
| DepartmentWorkItem.receivedUnitQuantityUom | Received Unit Quantity UOM | text |
| DepartmentWorkItem.processedQuantity | Processed (Inspected) | qty |
| DepartmentWorkItem.transferredQuantity | Transferred (PASS sent on) | qty |
| DepartmentWorkItem.garmentCategory | Garment Category | text |
| DepartmentWorkItem.styleRef | Style Ref | text |
| DepartmentWorkItem.sourceAllocationId | Source Allocation ID | text |
| DepartmentWorkItem.sourceWorkItemId | Source Work Item ID | text |
| DepartmentWorkItem.takenQuantity | Taken Quantity | qty |
| DepartmentWorkItem.defectQuantity | Defect Quantity | qty |
| DepartmentWorkItem.passedQuantity | Passed Quantity | qty |
| DepartmentWorkItem.rejectedQuantity | Rejected Quantity | qty |
| DepartmentWorkItem.reworkQuantity | Rework Quantity | qty |
| DepartmentWorkItem.rejectSentQuantity | Rejects Sent | qty |
| DepartmentWorkItem.reworkSentQuantity | Rework Sent | qty |
| DepartmentWorkItem.heldQuantity | Held Quantity | qty |
| DepartmentWorkItem.receivedAt | Received At | date |
| DepartmentWorkItem.receivedById | Received By ID | text |
| DepartmentWorkItem.receiptRemarks | Receipt Remarks | wrap |
| DepartmentWorkItem.expectedCompletionDate | Expected Completion | date |
| DepartmentWorkItem.startedAt | Started At | date |
| DepartmentWorkItem.completedAt | Completed At | date |
| DepartmentWorkItem.lastTransferredAt | Last Transferred At | date |
| DepartmentWorkItem.remarks | Remarks | wrap |
| DepartmentWorkItem.createdAt | Created At | date |
| DepartmentWorkItem.updatedAt | Updated At | date |

## ShrinkageRecord -> sheet "Shrinkage"

| Schema field | Column header | Kind |
|---|---|---|
| ShrinkageRecord.id | Shrinkage ID | text |
| ShrinkageRecord.challanId | Challan ID | text |
| ShrinkageRecord.challanItemId | Challan Item ID | text |
| ShrinkageRecord.programId | Production Sheet ID | text |
| ShrinkageRecord.originalQty | Original Quantity | quantity |
| ShrinkageRecord.originalUnit | Original Unit | text |
| ShrinkageRecord.shrinkageQty | Shrinkage Quantity | quantity |
| ShrinkageRecord.shrinkageUnit | Shrinkage Unit | text |
| ShrinkageRecord.remainingQty | Remaining Quantity | quantity |
| ShrinkageRecord.remarks | Remarks | wrap |
| ShrinkageRecord.source | Source | text |
| ShrinkageRecord.createdById | Created By ID | text |
| ShrinkageRecord.updatedById | Updated By ID | text |
| ShrinkageRecord.createdAt | Created At | date |
| ShrinkageRecord.updatedAt | Updated At | date |
