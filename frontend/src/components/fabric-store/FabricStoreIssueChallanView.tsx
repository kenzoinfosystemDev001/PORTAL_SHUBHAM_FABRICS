'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Send,
  FileText,
  Printer,
  Download,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Eye,
  ArrowLeft,
  Plus,
  Trash2,
  Calendar,
  Building2,
  Hash,
  Sparkles,
  Lock,
  AlertTriangle,
  Check,
} from 'lucide-react';
import {
  downloadProductionSheetHtml,
  printProductionSheet,
} from '@/lib/download-production-sheet';
import { ProductionSheetPrintModal } from '@/components/ProductionSheetPrintModal';
import { newSubmissionKey } from '@/components/challan/ChallanNumberField';
import { quantityPairError } from '@/components/challan/AverageField';
import { addTotals, formatTotals, totalsByUnit } from '@/lib/challan-units.mjs';
import { SheetBreakdown } from '@/components/challan/IncomingChallanPicker';
import { ProductionSheetQuickView } from '@/components/challan/ProductionSheetQuickView';
import { sheetDesignLabel } from '@/lib/challan-sheets.mjs';
import { releaseStaged, uploadDocumentImages, type StagedImage } from '@/lib/document-images/client';
import { DocumentImagePicker } from '@/components/documents/DocumentImagePicker';
import { DocumentImagesPanel } from '@/components/documents/DocumentImagesPanel';

import {
  ColorFabricMeasurementTable,
  ChallanItemData,
  createBlankChallanItem,
  DepartmentInOutTracking,
} from '@/components/ColorFabricMeasurementTable';

interface FabricStoreIssueChallanViewProps {
  fixedTarget?: 'DYEING' | 'EMBROIDERY';
}

export function FabricStoreIssueChallanView({ fixedTarget }: FabricStoreIssueChallanViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preselectedProgramId = searchParams?.get('programId');
  const queryTo = searchParams?.get('to')?.toUpperCase();

  const destinationDepartment: 'DYEING' | 'EMBROIDERY' =
    fixedTarget ||
    (queryTo === 'EMBROIDERY' ? 'EMBROIDERY' : 'DYEING');

  const challanContext = destinationDepartment === 'DYEING' ? 'STORE_DYEING' : 'STORE_EMBROIDERY';

  // Loading & base data
  const [loading, setLoading] = useState(true);
  const [programs, setPrograms] = useState<any[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState<string>(preselectedProgramId || '');

  // Form Fields
  const [challanNumber, setChallanNumber] = useState('');
  const [challanNumberError, setChallanNumberError] = useState<string | null>(null);
  // One key per form fill, so a retried or double-clicked submit cannot create two challans.
  const [submissionKey, setSubmissionKey] = useState(newSubmissionKey);
  const [challanDate, setChallanDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [sourceDept] = useState('Fabric Store');
  const [destDept] = useState(destinationDepartment === 'DYEING' ? 'Dyeing' : 'Embroidery');
  const [priority, setPriority] = useState('NORMAL');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [designNumber, setDesignNumber] = useState('');
  const [serialNumber, setSerialNumber] = useState('');

  // In / Out Tracking across departments
  const [storeTracking, setStoreTracking] = useState<DepartmentInOutTracking>({
    fabricIn: 0,
    fabricOut: 0,
    fabricUnit: 'MTR',
    defectivePieces: 0,
    defectiveShelfLocation: 'DEF-SHELF-STORE (Fabric Store Quarantined Shelf)',
    defectReason: 'Weaving Slub / Fabric Tear',
    detectedFromDept: 'PROGRAMMING',
    detectedFromChallanId: null,
    detectedFromChallanNumber: null,
  });

  // Production Sheets on this challan, in the order added (the first is the challan's own sheet). The
  // user adds every sheet explicitly; each sheet has its own Color / Fabric / Measurement lines.
  const [sheetIds, setSheetIds] = useState<string[]>([]);
  const [itemsBySheet, setItemsBySheet] = useState<Record<string, ChallanItemData[]>>({});
  // Lines of the sheet being edited (selectedProgramId).
  const items = itemsBySheet[selectedProgramId] || [createBlankChallanItem(challanContext)];
  const setItems = (update: ChallanItemData[] | ((current: ChallanItemData[]) => ChallanItemData[])) =>
    setItemsBySheet((prev) => {
      const current = prev[selectedProgramId] || [createBlankChallanItem(challanContext)];
      return { ...prev, [selectedProgramId]: typeof update === 'function' ? update(current) : update };
    });

  // Store Incharge (Name / Contact)
  const [storeInchargeName, setStoreInchargeName] = useState('Fabric Store Incharge');
  const [storeInchargeContact, setStoreInchargeContact] = useState('');

  // UI States
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [showSheetModal, setShowSheetModal] = useState(false);
  const [issuedChallan, setIssuedChallan] = useState<any>(null);
  // Photos chosen on this form. They are uploaded only after the challan record exists.
  const [challanImages, setChallanImages] = useState<StagedImage[]>([]);
  const [challanImageNotice, setChallanImageNotice] = useState<string | null>(null);

  // Fabric Store Stock Availability Gate State
  const [fabricAvailability, setFabricAvailability] = useState<any | null>(null);
  const [availabilityUnit, setAvailabilityUnit] = useState<'MTR' | 'PCS'>('MTR');
  const [checkingAvailability, setCheckingAvailability] = useState(false);

  const loadAvailability = async (progId: string, unit?: 'MTR' | 'PCS') => {
    if (!progId) return;
    try {
      setCheckingAvailability(true);
      const params = new URLSearchParams({ programId: progId });
      if (unit) params.set('unit', unit);
      const res = await fetch(`/api/fabric-store/check-availability?${params.toString()}`);
      const json = await res.json();
      if (res.ok && json.data) {
        setFabricAvailability(json.data);
      }
    } catch (err) {
      console.error('Failed to load fabric availability:', err);
    } finally {
      setCheckingAvailability(false);
    }
  };

  // Load Programs & Next Challan Number
  const loadData = async () => {
    try {
      setLoading(true);
      setError('');

      const progRes = await fetch('/api/programs');
      const progData = await progRes.json();

      // Only sheets with an active (not cancelled) challan received in the Fabric Store can be issued onward.
      let progList: any[] = (Array.isArray(progData) ? progData : []).filter((p: any) =>
        (p.challans || []).some((c: any) => c.toDepartment === 'STORE' && c.status !== 'CANCELLED')
      );

      if (destinationDepartment === 'DYEING') {
        progList = [...progList].sort((a, b) => {
          if (a.fabricDyeingRequired === b.fabricDyeingRequired) return 0;
          return a.fabricDyeingRequired ? -1 : 1;
        });
      }

      setPrograms(progList);

      if (typeof window !== 'undefined') {
        try {
          const savedUser = localStorage.getItem('subham_mes_user');
          if (savedUser) {
            const parsed = JSON.parse(savedUser);
            if (parsed.fullName) setStoreInchargeName(parsed.fullName);
            if (parsed.phone || parsed.contact) setStoreInchargeContact(parsed.phone || parsed.contact);
          }
        } catch {}
      }

      // Only a sheet named in the link is added; otherwise the user chooses (never the first in the list).
      const targetProg = preselectedProgramId ? progList.find((p) => p.id === preselectedProgramId) : null;
      if (targetProg) addSheet(targetProg, []);
    } catch (err: any) {
      setError(err.message || 'Failed to load initial data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [preselectedProgramId, destinationDepartment]);

  // Adds a Production Sheet to the challan and makes it the sheet being edited. The first sheet also
  // fills the challan's reference fields.
  const addSheet = (prog: any, current: string[] = sheetIds) => {
    if (!prog) return;
    if (current.includes(prog.id)) return activateSheet(prog);
    setSheetIds([...current, prog.id]);
    // Line units are not pre-selected (the user chooses MTR or PCS per line).
    setItemsBySheet((prev) => ({ ...prev, [prog.id]: prev[prog.id] || [createBlankChallanItem(challanContext)] }));
    if (current.length === 0) handleProgramSelect(prog);
    else activateSheet(prog);
  };

  // Switches the lines and the stock check to another sheet already on the challan.
  const activateSheet = (prog: any) => {
    setSelectedProgramId(prog.id);
    const unit: 'MTR' | 'PCS' = prog.quantityMeasurement === 'PCS' ? 'PCS' : 'MTR';
    setAvailabilityUnit(unit);
    loadAvailability(prog.id, unit);
  };

  const removeSheet = (id: string) => {
    const next = sheetIds.filter((s) => s !== id);
    setSheetIds(next);
    setItemsBySheet((prev) => {
      const { [id]: _removed, ...rest } = prev;
      return rest;
    });
    if (id === selectedProgramId) {
      const first = programs.find((p) => p.id === next[0]);
      if (first) activateSheet(first);
      else {
        setSelectedProgramId('');
        setFabricAvailability(null);
      }
    }
    // The challan's reference fields follow its first sheet.
    if (sheetIds[0] === id && next[0]) {
      const first = programs.find((p) => p.id === next[0]);
      if (first) {
        setSerialNumber(first.programSerialNo || first.programNumber || '');
        setDesignNumber(String(first.designNumber || first.wilcomDesignNumber || '').trim());
      }
    }
  };

  // Synchronize form reference fields from the challan's first Production Sheet
  // All business entry fields remain blank as per Master Prompt rules
  const handleProgramSelect = (prog: any) => {
    if (!prog) return;
    setSelectedProgramId(prog.id);
    setSerialNumber(prog.programSerialNo || prog.programNumber || '');
    setDesignNumber(String(prog.designNumber || prog.wilcomDesignNumber || '').trim());
    setPriority(prog.priority || 'NORMAL');

    if (prog.deliveryDate) {
      const dt = new Date(prog.deliveryDate).toISOString().split('T')[0];
      setDeliveryDate(dt);
    } else {
      setDeliveryDate('');
    }

    const targetQ = Number(prog.targetQuantity || prog.fabricIssuedToDyeing || 0);
    const initialUnit: 'MTR' | 'PCS' = prog.quantityMeasurement === 'PCS' ? 'PCS' : 'MTR';
    setAvailabilityUnit(initialUnit);
    // Line units are not pre-selected: the programme's quantity unit describes pieces to make, not the fabric issued.
    setStoreTracking((prev) => ({
      ...prev,
      fabricIn: targetQ,
      fabricOut: Math.max(0, targetQ - prev.defectivePieces),
      fabricUnit: initialUnit,
      detectedFromDept: 'PROGRAMMING',
    }));

    // Trigger Fabric Store stock verification
    loadAvailability(prog.id, initialUnit);
  };

  const handleItemsChange = (nextItems: ChallanItemData[]) => {
    setItems(nextItems);
    const selectedRow = nextItems.find(
      (item) => Number(item.measurement) > 0 || item.fabric.trim() || item.color.trim()
    ) || nextItems[0];
    const nextUnit = selectedRow?.unit;
    if (selectedProgramId && nextUnit && nextUnit !== availabilityUnit) {
      setAvailabilityUnit(nextUnit);
      loadAvailability(selectedProgramId, nextUnit);
    }
  };

  const selectedProgram = programs.find((p) => p.id === selectedProgramId);
  const sheetOf = (id: string) => programs.find((p) => p.id === id);
  // Sheets are picked and named by Design No. (then Serial No.) on this screen.
  const sheetName = (p: any) => sheetDesignLabel(p);
  // The Design Number is the search key: the dropdown lists every eligible sheet with exactly that Design No.,
  // each on its own (several sheets, e.g. TOP / BOTTOM / DUPATTA, may share one). The Serial No. is the chosen
  // sheet's own identifier, never a filter; the sheet itself is linked by its unique ID.
  const designOf = (p: any) => String(p?.designNumber || p?.wilcomDesignNumber || '').trim();
  const serialOf = (p: any) => String(p?.programSerialNo || p?.programNumber || '').trim();
  const designOptions = Array.from(new Set(programs.map(designOf).filter(Boolean))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const designKey = designNumber.trim().toLowerCase();
  const matchingSheets = designKey ? programs.filter((p) => designOf(p).toLowerCase() === designKey && !sheetIds.includes(p.id)) : [];
  const challanSerials = sheetIds.map((id) => serialOf(sheetOf(id))).filter(Boolean);
  // Lines with details, per sheet on the challan (only measured rows are material leaving the store).
  const sheetLines = sheetIds.map((id) => ({
    id,
    program: sheetOf(id),
    rows: (itemsBySheet[id] || []).filter((it) => it.fabric.trim() || it.color.trim() || String(it.measurement).trim()),
  }));
  const breakdownRows = sheetLines.flatMap((s) =>
    s.rows
      .filter((it) => Number(it.measurement) > 0)
      .map((it, index) => ({
        key: `${s.id}-${index}`,
        program: s.program,
        fabric: it.fabric || s.program?.fabricName || 'Fabric',
        colour: it.color,
        quantity: Number(it.measurement),
        uom: it.unit === 'PCS' ? 'PCS' : 'MTR',
      })),
  );

  // Submit Challan Store to Dyeing
  /**
   * Uploads the staged photos once the challan record exists. Photos that fail stay staged for another try; a failure
   * here does not undo the dispatch, because the challan itself is already saved.
   */
  const attachChallanImages = async (challanId: string) => {
    const files = challanImages;
    setChallanImageNotice(null);
    try {
      const outcome = await uploadDocumentImages({ kind: 'challan', id: challanId, files: files.map((s) => s.file) });
      const failed = new Set(outcome.failures.map((f) => f.index));
      releaseStaged(files.filter((_, i) => !failed.has(i)));
      setChallanImages(files.filter((_, i) => failed.has(i)));
      if (outcome.failures.length > 0) {
        setChallanImageNotice(
          `The challan was dispatched, but ${outcome.failures.length} image${outcome.failures.length === 1 ? '' : 's'} could not be saved (${outcome.failures
            .map((f) => f.fileName)
            .join(', ')}). Add them again from the Challan Images section below.`,
        );
      }
    } catch (err: any) {
      setChallanImageNotice(`The challan was dispatched, but the images could not be uploaded: ${err?.message || 'try again'}. Add them again from the Challan Images section below.`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (sheetIds.length === 0 || !selectedProgram) {
      setError('Please add the Production Sheet (Design No.) this challan is issued for.');
      return;
    }

    if (!challanNumber.trim()) {
      setChallanNumberError('Challan Number is required.');
      setError('Enter the Challan Number.');
      return;
    }
    setChallanNumberError(null);

    const badSheet = sheetLines.find((s) => s.rows.some((item) => !Number.isFinite(Number(item.measurement)) || Number(item.measurement) <= 0));
    if (badSheet) {
      setError(`Sheet ${sheetName(badSheet.program)}: enter a positive measurement for every challan item.`);
      return;
    }
    const emptySheet = sheetLines.find((s) => s.rows.length === 0);
    if (emptySheet) {
      setError(`Sheet ${sheetName(emptySheet.program)} has no items. Add its fabric lines or remove the sheet from this challan.`);
      return;
    }
    // The lines of every sheet on the challan, in order.
    const rowsWithDetails = sheetLines.flatMap((s) => s.rows);
    if (rowsWithDetails.some((item) => !item.unit)) {
      setError('Select MTR or PCS for every challan item.');
      return;
    }
    if (rowsWithDetails.some((item) => String(item.average ?? '').trim() !== '' && !(Number(item.average) >= 0))) {
      setError('Average must be a number of zero or more.');
      return;
    }
    if (rowsWithDetails.some((item) => String(item.average ?? '').trim() !== '' && !item.averageUnit)) {
      setError('Select MTR or PCS for every Average.');
      return;
    }
    const unitQuantityErrorOf = (item: ChallanItemData) =>
      quantityPairError(String(item.unitQuantity ?? ''), item.unitQuantityUnit || '', 'Unit quantity', true);
    const badUnitQuantity = rowsWithDetails.findIndex((item) => unitQuantityErrorOf(item));
    if (badUnitQuantity >= 0) {
      const message = unitQuantityErrorOf(rowsWithDetails[badUnitQuantity])!;
      setError(`Item #${badUnitQuantity + 1}: ${message[0].toUpperCase()}${message.slice(1)}.`);
      return;
    }
    // Every line carries its own Production Sheet.
    const validItems = sheetLines.flatMap((s) => s.rows.filter((item) => Number(item.measurement) > 0).map((item) => ({ ...item, sheet: s.program })));

    if (validItems.length === 0) {
      setError('Please enter at least one item in the Color / Fabric / Measurement table.');
      return;
    }
    // Each line keeps its own unit; meters and pieces are totalled and stocked separately.
    const lineUnit = (item: ChallanItemData): 'MTR' | 'PCS' => item.unit as 'MTR' | 'PCS';
    const issueTotals = totalsByUnit(validItems.map((item) => ({ quantity: Number(item.measurement), uom: lineUnit(item) })));
    const issueUnits = Object.keys(issueTotals) as Array<'MTR' | 'PCS'>;
    const singleUnit = issueUnits.length === 1 ? issueUnits[0] : null;
    // The API checks availability for every unit on the challan before creating it.
    if (
      issueUnits.includes(fabricAvailability?.requiredUnit) &&
      !fabricAvailability.isAvailable
    ) {
      setError(
        `Fabric (${fabricAvailability.fabricName || 'fabric'}) is unavailable in the Fabric Store. Production sheet cannot move to ${destDept} until fabric arrives and is in stock.`
      );
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      return;
    }
    // The defective quantity is in the tracking unit, which must be one of the issued units.
    const defectiveUnit = storeTracking.fabricUnit;
    const challanDefectiveQuantity = issueUnits.includes(defectiveUnit) ? storeTracking.defectivePieces : 0;
    const inTotals = addTotals({ ...issueTotals }, challanDefectiveQuantity > 0 ? { [defectiveUnit]: challanDefectiveQuantity } : {});

    try {
      setSubmitting(true);
      setError('');

      // Map ColorFabricMeasurementTable items to ChallanItem database schema
      const challanItems = validItems.map((item) => ({
        programId: item.sheet?.id,
        itemDescription: `${item.fabric || 'Fabric'} — ${item.color || 'Standard'}`,
        unitType: 'ROLL',
        quantity: Number(item.measurement),
        uom: lineUnit(item),
        fabricCode: item.fabric || item.sheet?.fabricName || 'FABRIC',
        // Current colour and the colour Dyeing must achieve are stored separately per line.
        colour: item.color || null,
        requiredDyeColor: destinationDepartment === 'DYEING' ? item.requiredDyeColor || null : null,
        requiredDyeQuantity: destinationDepartment === 'DYEING' ? item.requiredDyeQuantity || null : null,
        fabricProcessingStatus: destinationDepartment === 'EMBROIDERY' ? 'Undyed' : undefined,
        rollNumber: item.rollNumber || null,
        // This fabric's own width (each line keeps its own).
        width: (item.width || '').trim() || null,
        average: String(item.average ?? '').trim() === '' ? null : Number(item.average),
        averageUnit: String(item.average ?? '').trim() === '' ? null : item.averageUnit || null,
        unitQuantity: Number(item.unitQuantity),
        unitQuantityUom: item.unitQuantityUnit || null,
        remarks: item.remarks || null,
      }));

      const payload = {
        idempotencyKey: submissionKey,
        challanNumber: challanNumber.trim(),
        challanType: destinationDepartment === 'DYEING' ? 'STORE_TO_DYEING' : 'STORE_TO_EMBROIDERY',
        // The challan's own sheet is the first one added; each line names its own.
        programId: sheetIds[0],
        fromDepartment: 'STORE',
        toDepartment: destinationDepartment,
        priority: priority || 'NORMAL',
        issuedDate: challanDate,
        // Header totals exist only for a single-unit challan; the server derives the rest from the lines.
        fabricIn: singleUnit ? inTotals[singleUnit] : undefined,
        defectivePieces: challanDefectiveQuantity,
        defectiveUnit: challanDefectiveQuantity > 0 ? defectiveUnit : undefined,
        defectiveShelfLocation: storeTracking.defectiveShelfLocation,
        defectReason: storeTracking.defectReason,
        fabricOut: singleUnit ? issueTotals[singleUnit] : undefined,
        fabricUnit: singleUnit || undefined,
        detectedFromDepartment: storeTracking.detectedFromDept || 'PROGRAMMING',
        // No system details in remarks: design, quantities and the defect are saved in their own fields.
        inchargeName: storeInchargeName.trim() || undefined,
        items: challanItems,
      };

      const res = await fetch('/api/challans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.field === 'challanNumber') setChallanNumberError(data.error);
        throw new Error(data.error || `Failed to dispatch challan to ${destDept}`);
      }

      if (challanImages.length > 0 && data?.id) {
        await attachChallanImages(data.id);
      }

      setIssuedChallan({
        ...data,
        program: sheetOf(sheetIds[0]) || selectedProgram,
        destinationDepartment,
        storeInchargeName,
        storeInchargeContact,
        tableItems: validItems,
      });
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err: any) {
      setError(err.message || 'Error submitting challan');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setIssuedChallan(null);
    setError('');
    releaseStaged(challanImages);
    setChallanImages([]);
    setChallanImageNotice(null);
    setChallanNumber('');
    setChallanNumberError(null);
    setSubmissionKey(newSubmissionKey());
    setSheetIds([]);
    setItemsBySheet({});
    setSelectedProgramId('');
    setFabricAvailability(null);
    loadData();
  };

  return (
    <div className="min-h-screen bg-brand-50 pb-24">
      {/* TOP NAVIGATION / HEADER */}
      <header className="bg-white border-b border-neutral-200 sticky top-0 z-30 px-4 sm:px-8 py-3.5 shadow-2xs">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/fabric-store"
              className="p-1.5 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 rounded-md transition"
              title="Back to Fabric Store"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-brand-700">
                  FABRIC STORE
                </span>
                <span className="text-neutral-700">/</span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                  MY WORK
                </span>
              </div>
              <h1 className="text-lg font-bold text-neutral-900 flex items-center gap-2">
                <Send className="w-4 h-4 text-brand-600" />
                <span>Challan Store to {destDept}</span>
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {selectedProgram && (
              <button
                type="button"
                onClick={() => setShowSheetModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-brand-50 hover:bg-brand-100 text-brand-800 border border-brand-300 rounded-lg text-xs font-bold transition shadow-2xs"
              >
                <FileText className="w-3.5 h-3.5 text-brand-700" />
                <span>Show Production Sheet</span>
              </button>
            )}
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="p-2 text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 rounded-lg transition"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      <main className="p-4 sm:p-8 max-w-6xl mx-auto space-y-6">
        <ProductionSheetQuickView
          sheets={sheetIds.map((id) => sheetOf(id)).filter(Boolean)}
          title={sheetIds.length > 1 ? "Production Sheets on this challan" : "Production Sheet"}
          emptyText="Select the Production Sheet (Design No.) below to open it here."
        />
        {/* ERROR NOTIFICATION */}
        {error && (
          <div className="p-3.5 bg-danger-50 border border-danger-200 rounded-xl text-xs text-danger-800 flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-danger-600 shrink-0" />
            <span className="font-medium">{error}</span>
          </div>
        )}

        {/* ============================================================== */}
        {/* SUCCESS CONFIRMATION STATE                                     */}
        {/* ============================================================== */}
        {issuedChallan ? (
          <div className="bg-white border border-accent-200 rounded-2xl p-6 sm:p-8 shadow-xs space-y-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 bg-accent-100 text-accent-800 rounded-xl flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest text-neutral-700 block">
                  CHALLAN DISPATCHED &amp; SYNCED
                </span>
                <h2 className="text-xl font-bold text-neutral-900 mt-0.5">
                  Challan {issuedChallan.challanNumber} Dispatched to {issuedChallan.destinationDepartment === 'DYEING' ? 'Dyeing' : 'Embroidery'} Department
                </h2>
                <p className="text-xs text-neutral-600 mt-1">
                  The Production Sheet and Challan items have been transferred to the {destDept} department worklist.
                </p>
              </div>
            </div>

            {/* SUMMARY GRID */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 p-4 bg-neutral-50 border border-neutral-200/80 rounded-xl text-xs">
              <div>
                <span className="text-neutral-500 block text-[10px] uppercase font-semibold">Challan Number</span>
                <strong className="font-mono text-neutral-900 text-sm">{issuedChallan.challanNumber}</strong>
              </div>
              <div>
                <span className="text-neutral-500 block text-[10px] uppercase font-semibold">Production Serial Number</span>
                <strong className="font-mono text-brand-800 text-sm">
                  {issuedChallan.program?.programSerialNo || issuedChallan.program?.programNumber || '—'}
                </strong>
              </div>
              <div>
                <span className="text-neutral-500 block text-[10px] uppercase font-semibold">Production Design Number</span>
                <strong className="text-neutral-900">{designNumber || '—'}</strong>
              </div>
              <div>
                <span className="text-neutral-500 block text-[10px] uppercase font-semibold">Priority</span>
                <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-brand-100 text-brand-800 uppercase">
                  {priority}
                </span>
              </div>
              <div>
                <span className="text-neutral-500 block text-[10px] uppercase font-semibold">Source</span>
                <strong className="text-neutral-900">{sourceDept}</strong>
              </div>
              <div>
                <span className="text-neutral-500 block text-[10px] uppercase font-semibold">Destination</span>
                <strong className="text-neutral-900">{destDept}</strong>
              </div>
              <div>
                <span className="text-neutral-500 block text-[10px] uppercase font-semibold">Store Incharge</span>
                <strong className="text-neutral-900">{storeInchargeName || '—'}</strong>
              </div>
              <div>
                <span className="text-neutral-500 block text-[10px] uppercase font-semibold">Contact</span>
                <span className="text-neutral-700">{storeInchargeContact || '—'}</span>
              </div>
            </div>

            {/* CHALLAN IMAGES */}
            {challanImageNotice && <p className="text-xs text-amber-700">{challanImageNotice}</p>}
            {issuedChallan.id && <DocumentImagesPanel kind="challan" id={issuedChallan.id} />}

            {/* ACTION BUTTONS */}
            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-neutral-100">
              <Link
                href={`/challans/${issuedChallan.id}`}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-brand-700 hover:bg-brand-800 text-white text-xs font-bold rounded-lg shadow-xs transition"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>View &amp; Print Challan Slip</span>
              </Link>
              <button
                type="button"
                onClick={() => printProductionSheet(issuedChallan.program)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-neutral-100 hover:bg-neutral-200 text-neutral-900 text-xs font-semibold rounded-lg transition"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print Production Sheet</span>
              </button>
              <button
                type="button"
                onClick={() => downloadProductionSheetHtml(issuedChallan.program)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg shadow-xs transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download HTML</span>
              </button>
              <Link
                href={destinationDepartment === 'DYEING' ? '/dyeing/my-work/incoming' : '/embroidery/my-work/incoming'}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-brand-50 hover:bg-brand-100 border border-brand-300 text-brand-900 text-xs font-bold rounded-lg transition"
              >
                <Eye className="w-3.5 h-3.5 text-brand-700" />
                <span>View in {destDept} Worklist →</span>
              </Link>
              <button
                type="button"
                onClick={handleReset}
                className="flex items-center gap-1.5 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-lg shadow-xs transition ml-auto"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Issue Another Challan</span>
              </button>
            </div>
          </div>
        ) : (
          /* ============================================================== */
          /* FORM: (Challan Store to Dyeing)                                */
          /* Exact field layout specified in handwritten sketch             */
          /* ============================================================== */
          <form onSubmit={handleSubmit} className="bg-white border border-neutral-200/90 rounded-2xl p-6 sm:p-8 shadow-xs space-y-6">
            {/* CARD TITLE & "Show Production sheet" BUTTON */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-200 pb-4">
              <div>
                <h2 className="text-xl font-bold font-serif text-neutral-900">
                  (Challan Store to {destDept})
                </h2>
                <span className="text-xs text-neutral-500">
                  Dispatch production lots and master traveler from Fabric Store to Dyeing department
                </span>
              </div>

              {selectedProgram ? (
                <button
                  type="button"
                  onClick={() => setShowSheetModal(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold shadow-xs transition"
                >
                  <FileText className="w-4 h-4" />
                  <span>Show Production sheet</span>
                </button>
              ) : (
                <span className="text-xs text-neutral-500 italic">
                  Select the Production Sheet (Design No.) to preview it
                </span>
              )}
            </div>

            {/* LINE BY LINE FORM FIELDS */}
            <div className="space-y-4">
              {/* 1. CHALLAN NUMBER */}
              <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                <label className="text-xs font-bold text-neutral-700 sm:text-right sm:pr-4">
                  Challan Number <span className="text-danger-600">*</span>
                </label>
                <div className="sm:col-span-2 max-w-lg">
                  <input
                    type="text"
                    value={challanNumber}
                    onChange={(e) => {
                      setChallanNumber(e.target.value);
                      setChallanNumberError(null);
                    }}
                    required
                    placeholder=""
                    autoComplete="off"
                    aria-invalid={Boolean(challanNumberError)}
                    className={`w-full text-xs font-mono font-bold text-neutral-900 border rounded-lg px-3 py-2 bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-500 focus:border-transparent transition ${
                      challanNumberError ? 'border-danger-500' : 'border-neutral-300'
                    }`}
                  />
                  {challanNumberError && (
                    <p className="mt-1 text-[11px] font-semibold text-danger-700">{challanNumberError}</p>
                  )}
                </div>
              </div>

              {/* 2. CHALLAN DATE */}
              <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                <label className="text-xs font-bold text-neutral-700 sm:text-right sm:pr-4">
                  Challan Date <span className="text-danger-600">*</span>
                </label>
                <div className="sm:col-span-2 max-w-lg">
                  <input
                    type="date"
                    value={challanDate}
                    onChange={(e) => setChallanDate(e.target.value)}
                    required
                    className="w-full text-xs border border-neutral-300 rounded-lg px-3 py-2 bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-500 focus:border-transparent transition"
                  />
                </div>
              </div>

              {/* 3. SOURCE (Fabric store) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                <label className="text-xs font-bold text-neutral-700 sm:text-right sm:pr-4">
                  Source (Fabric store)
                </label>
                <div className="sm:col-span-2 max-w-lg">
                  <div className="w-full text-xs font-semibold text-neutral-900 border border-neutral-200 rounded-lg px-3 py-2 bg-neutral-100 flex items-center justify-between">
                    <span>{sourceDept}</span>
                    <span className="text-[10px] font-bold text-brand-800 bg-brand-100 px-2 py-0.5 rounded uppercase">
                      STORE
                    </span>
                  </div>
                </div>
              </div>

              {/* 4. DESTINATION (Dyeing) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                <label className="text-xs font-bold text-neutral-700 sm:text-right sm:pr-4">
                  Destination (Dyeing)
                </label>
                <div className="sm:col-span-2 max-w-lg">
                  <div className="w-full text-xs font-semibold text-neutral-900 border border-neutral-200 rounded-lg px-3 py-2 bg-neutral-100 flex items-center justify-between">
                    <span>{destDept}</span>
                    <span className="text-[10px] font-bold text-brand-800 bg-brand-100 px-2 py-0.5 rounded uppercase">
                      DYEING
                    </span>
                  </div>
                </div>
              </div>

              {/* 5. PRIORITY */}
              <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                <label className="text-xs font-bold text-neutral-700 sm:text-right sm:pr-4">
                  Priority
                </label>
                <div className="sm:col-span-2 max-w-lg">
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                    className="w-full text-xs font-semibold border border-neutral-300 rounded-lg px-3 py-2 bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-500 focus:border-transparent transition cursor-pointer"
                  >
                    <option value="NORMAL">NORMAL</option>
                    <option value="HIGH">HIGH</option>
                    <option value="URGENT">URGENT</option>
                    <option value="LOW">LOW</option>
                  </select>
                </div>
              </div>

              {/* 6. DELIVERY DATE */}
              <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                <label className="text-xs font-bold text-neutral-700 sm:text-right sm:pr-4">
                  Delivery Date
                </label>
                <div className="sm:col-span-2 max-w-lg">
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    className="w-full text-xs border border-neutral-300 rounded-lg px-3 py-2 bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-500 focus:border-transparent transition"
                  />
                </div>
              </div>

              {/* 7. DESIGN NUMBER: the key the Production Sheet dropdown is filtered by */}
              <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                <label htmlFor="fs-design-number" className="text-xs font-bold text-neutral-700 sm:text-right sm:pr-4">
                  Production Design Number <span className="text-danger-600">*</span>
                </label>
                <div className="sm:col-span-2 max-w-lg">
                  <input
                    id="fs-design-number"
                    type="text"
                    list="fs-design-numbers"
                    value={designNumber}
                    onChange={(e) => setDesignNumber(e.target.value)}
                    placeholder="Enter or pick the Design Number"
                    autoComplete="off"
                    className="w-full text-xs font-mono font-medium text-neutral-900 border border-neutral-300 rounded-lg px-3 py-2 bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-500 focus:border-transparent transition"
                  />
                  <datalist id="fs-design-numbers">
                    {designOptions.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* 8. SERIAL NUMBER: the chosen sheet's own identifier (not a filter) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                <label className="text-xs font-bold text-neutral-700 sm:text-right sm:pr-4">
                  Production Serial Number
                </label>
                <div className="sm:col-span-2 max-w-lg">
                  <div className="w-full text-xs font-mono font-medium text-neutral-900 border border-neutral-200 rounded-lg px-3 py-2 bg-neutral-50 min-h-[34px]" aria-live="polite">
                    {challanSerials.length ? challanSerials.join(', ') : <span className="font-sans text-neutral-400">Filled from the Production Sheet you select</span>}
                  </div>
                </div>
              </div>

              {/* 9. PRODUCTION SHEET: every eligible sheet with exactly this Design Number, each on its own */}
              <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                <label className="text-xs font-bold text-neutral-700 sm:text-right sm:pr-4 sm:self-start sm:pt-2">
                  Production Sheet <span className="text-danger-600">*</span>
                </label>
                <div className="sm:col-span-2 max-w-lg space-y-2">
                  {sheetIds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5" role="list" aria-label="Production Sheets on this challan">
                      {sheetIds.map((id) => {
                        const p = sheetOf(id);
                        const active = id === selectedProgramId;
                        return (
                          <span
                            key={id}
                            role="listitem"
                            className={`inline-flex items-center rounded-lg border text-xs font-mono font-bold ${
                              active ? 'bg-brand-600 border-brand-600 text-white' : 'bg-white border-neutral-300 text-neutral-900'
                            }`}
                          >
                            <button type="button" onClick={() => p && activateSheet(p)} className="px-2.5 py-1.5 cursor-pointer" title="Edit this sheet's lines">
                              {sheetName(p)}
                            </button>
                            <button
                              type="button"
                              onClick={() => removeSheet(id)}
                              className={`px-1.5 py-1.5 border-l ${active ? 'border-white/30 hover:bg-brand-700' : 'border-neutral-200 hover:bg-danger-50 hover:text-danger-700'} rounded-r-lg cursor-pointer`}
                              aria-label={`Remove sheet ${sheetName(p)} from this challan`}
                              title="Remove from this challan"
                            >
                              ×
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}
                  <select
                    value=""
                    onChange={(e) => {
                      const prog = programs.find((p) => p.id === e.target.value);
                      if (prog) addSheet(prog);
                    }}
                    required={sheetIds.length === 0}
                    disabled={!designKey || matchingSheets.length === 0}
                    aria-label="Add a Production Sheet to this challan"
                    className="w-full text-xs font-mono font-bold text-neutral-900 border border-neutral-300 rounded-lg px-3 py-2 bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-500 focus:border-transparent transition cursor-pointer disabled:bg-neutral-50 disabled:text-neutral-400 disabled:cursor-not-allowed"
                  >
                    <option value="">
                      {!designKey
                        ? 'Enter the Production Design Number first'
                        : matchingSheets.length === 0
                          ? `No ${sheetIds.length ? 'other ' : ''}Production Sheet with Design No. ${designNumber.trim()}`
                          : sheetIds.length
                            ? `Add another sheet of Design No. ${designNumber.trim()} (${matchingSheets.length})`
                            : `Select the Production Sheet of Design No. ${designNumber.trim()} (${matchingSheets.length})`}
                    </option>
                    {matchingSheets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {[
                          p.programNumber,
                          `Serial ${serialOf(p) || '—'}`,
                          p.mainStyle || p.productCategory || null,
                          [p.fabricName, p.fabricColor].filter(Boolean).join(' / ') || null,
                          p.clientName || p.buyerName || null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </option>
                    ))}
                  </select>
                  {designKey && matchingSheets.length === 0 && sheetIds.length === 0 && (
                    <p className="text-[11px] text-danger-700">
                      No Production Sheet received in the Fabric Store has Design No. {designNumber.trim()}. Check the number, or pick one from the suggestions.
                    </p>
                  )}
                  {sheetIds.length > 1 && (
                    <p className="text-[11px] text-neutral-500">
                      The lines below belong to the highlighted sheet. Each line keeps its own sheet on the challan and in every department after it.
                    </p>
                  )}
                </div>
              </div>

              {/* 10. COLOR / FABRIC / MEASUREMENT (Universal Challan Item Component with In/Cut/Out Tracking) */}
              <div className="pt-3 border-t border-neutral-200 space-y-3">
                {selectedProgram ? (
                  <>
                    {sheetIds.length > 1 && (
                      <p className="text-xs font-bold text-neutral-800">
                        Lines of sheet <span className="font-mono text-brand-800">{sheetName(selectedProgram)}</span>
                      </p>
                    )}
                    <ColorFabricMeasurementTable
                      key={selectedProgram.id}
                      items={items}
                      onChange={handleItemsChange}
                      context={challanContext}
                      programId={selectedProgram.id}
                      currentDepartment="STORE"
                      tracking={storeTracking}
                      onTrackingChange={setStoreTracking}
                      showInOutController={false}
                    />
                    {sheetIds.length > 1 && <SheetBreakdown title="All sheets on this challan" rows={breakdownRows} />}
                  </>
                ) : (
                  <p className="text-xs text-neutral-500 italic">Select the Production Sheet (Design No.) to enter its Color / Fabric / Measurement lines.</p>
                )}
              </div>

              {/* 11. STORE INCHARGE (Name / Contact) */}
              <div className="pt-3 border-t border-neutral-200">
                <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-2">
                  <label className="text-xs font-bold text-neutral-700 sm:text-right sm:pr-4">
                    Store Incharge (Name / Contact)
                  </label>
                  <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2 max-w-lg">
                    <input
                      type="text"
                      value={storeInchargeName}
                      onChange={(e) => setStoreInchargeName(e.target.value)}
                      placeholder=""
                      className="w-full text-xs font-medium border border-neutral-300 rounded-lg px-3 py-2 bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-500 focus:border-transparent transition"
                    />
                    <input
                      type="text"
                      value={storeInchargeContact}
                      onChange={(e) => setStoreInchargeContact(e.target.value)}
                      placeholder=""
                      className="w-full text-xs font-mono border border-neutral-300 rounded-lg px-3 py-2 bg-white focus:outline-hidden focus:ring-2 focus:ring-brand-500 focus:border-transparent transition"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* 11b. CHALLAN IMAGES: saved with the challan on submit */}
            <div className="pt-4 border-t border-neutral-200 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-neutral-900">Challan Images (optional)</h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Photos are uploaded after the challan is dispatched. Only the sending and receiving departments and Admin can view them.
                </p>
              </div>
              <DocumentImagePicker staged={challanImages} onChange={setChallanImages} existingCount={0} disabled={submitting} />
            </div>

            {/* 12. SUBMIT BUTTON */}
            <div className="pt-4 border-t border-neutral-200 flex items-center justify-between gap-4 flex-wrap">
              <div className="text-xs">
                {fabricAvailability && !fabricAvailability.isAvailable ? (
                  <span className="text-danger-700 font-bold flex items-center gap-1.5 bg-danger-50 border border-danger-200 px-3 py-1.5 rounded-lg">
                    <Lock className="w-4 h-4 text-danger-600 shrink-0" />
                    <span>Handoff locked: Fabric must be in store before moving to {destDept}.</span>
                  </span>
                ) : fabricAvailability?.isAvailable ? (
                  <span className="text-accent-800 font-semibold flex items-center gap-1.5 bg-accent-50 border border-accent-200 px-3 py-1.5 rounded-lg">
                    <CheckCircle2 className="w-4 h-4 text-accent-700 shrink-0" />
                    <span>Fabric verified in store. Cleared for dispatch to {destDept}.</span>
                  </span>
                ) : (
                  <span className="text-neutral-500 italic">Select program to verify store stock</span>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || (fabricAvailability && !fabricAvailability.isAvailable)}
                className={`inline-flex items-center gap-2 px-7 py-3 text-neutral-900 text-xs font-bold rounded-xl shadow-xs transition ${
                  fabricAvailability && !fabricAvailability.isAvailable
                    ? 'bg-neutral-300 cursor-not-allowed opacity-60'
                    : 'bg-brand-700 hover:bg-brand-100 cursor-pointer'
                }`}
              >
                {submitting ? (
                  <RefreshCw className="w-4 h-4 animate-spin text-brand-800" />
                ) : fabricAvailability && !fabricAvailability.isAvailable ? (
                  <Lock className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {submitting
                    ? 'Submitting Challan...'
                    : fabricAvailability && !fabricAvailability.isAvailable
                    ? `Movement Blocked — Fabric Not in Store`
                    : `Submit Challan to ${destDept}`}
                </span>
              </button>
            </div>
          </form>
        )}

        {/* ============================================================== */}
        {/* MODAL: MASTER PRODUCTION SHEET TRAVELER                       */}
        {/* ============================================================== */}
        <ProductionSheetPrintModal
          program={selectedProgram}
          isOpen={showSheetModal}
          onClose={() => setShowSheetModal(false)}
        />
      </main>
    </div>
  );
}
