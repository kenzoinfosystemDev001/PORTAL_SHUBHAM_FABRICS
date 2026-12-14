// Received quantity of a work line or order, shown in its own unit and, when the line also carries its Unit
// quantity in the other unit (MTR or PCS), in that unit too: "30 MTR · 3 PCS". Nothing is converted or added.

type ReceivedLine = {
  uom?: string | null;
  receivedUnitQuantity?: number | null;
  receivedUnitQuantityUom?: string | null;
};

const fmt = (value: number, unit: string) =>
  `${(Number(value) || 0).toLocaleString('en-IN', { maximumFractionDigits: unit === 'PCS' ? 0 : 2 })} ${unit}`;

/** `qty` is the received quantity in the line's own unit (receivedBasis). */
export function fmtReceived(item: ReceivedLine | null | undefined, qty: number): string {
  const unit = item?.uom || '';
  const parts = [fmt(qty, unit).trim()];
  const other = item?.receivedUnitQuantityUom;
  if ((other === 'MTR' || other === 'PCS') && other !== unit && item?.receivedUnitQuantity !== null && item?.receivedUnitQuantity !== undefined) {
    parts.push(fmt(item.receivedUnitQuantity, other));
  }
  return parts.join(' · ');
}
