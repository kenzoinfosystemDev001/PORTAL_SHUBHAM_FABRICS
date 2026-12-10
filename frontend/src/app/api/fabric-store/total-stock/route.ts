import { NextResponse } from 'next/server';
import { prisma } from '@shubham/database';
import { requireDepartment } from '@/lib/auth/department-access';
import { loadFabricStockView } from '@/lib/fabric-stock/balances';
import { FabricStockError, STOCK_TRANSACTION_OPTIONS, fabricStockErrorBody, removeStockBucket } from '@/lib/fabric-stock-ledger';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { user: authUser, response: authResponse } = await requireDepartment(request, 'STORE', 'PROGRAMMING');
  if (!authUser) return authResponse;
  try {
    const { searchParams } = new URL(request.url);
    const filterType = searchParams.get('type')?.toUpperCase(); // "UNDYED" | "KORA" | "DYED" | "ALL"
    const search = searchParams.get('search');

    // The calculation is shared with the Admin Fabric Store reports (see lib/fabric-stock/balances.ts).
    const view = await loadFabricStockView(prisma);

    let items = view.buckets.map((row) => ({ ...row }));

    // Filter by type if provided (support both UNDYED and KORA)
    if (filterType && filterType !== 'ALL') {
      const normalizedFilter = (filterType === 'KORA' || filterType === 'UNDYED') ? 'UNDYED' : filterType;
      items = items.filter((it) => it.fabricType === normalizedFilter);
    }

    // Filter by search query
    if (search) {
      const q = search.toLowerCase();
      items = items.filter((it) => it.itemName.toLowerCase().includes(q) || String(it.colour || '').toLowerCase().includes(q));
    }

    const normalizedSearch = search?.trim().toLowerCase();
    const filteredOutwardHistory = view.outwardHistory
      .filter((row) => !filterType || filterType === 'ALL' || row.fabricType === ((filterType === 'KORA') ? 'UNDYED' : filterType))
      .filter((row) => !normalizedSearch || [row.itemName, row.colour, row.challanNumber, row.destination, row.sourceDepartment]
        .some((value) => String(value || '').toLowerCase().includes(normalizedSearch)))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return NextResponse.json({
      data: items,
      summary: view.summary,
      outwardHistory: filteredOutwardHistory,
    });
  } catch (error: any) {
    console.error('Error fetching total fabric stock:', error);
    return NextResponse.json({ error: error.message || 'Failed to fetch total stock' }, { status: 500 });
  }
}

// DELETE /api/fabric-store/total-stock?key=<bucket key> - removes the current stock of one item.
export async function DELETE(request: Request) {
  const { user: authUser, response: authResponse } = await requireDepartment(request, 'STORE');
  if (!authUser) return authResponse;
  try {
    const key = new URL(request.url).searchParams.get('key');
    if (!key) return NextResponse.json({ error: 'Choose the stock item to remove.' }, { status: 400 });
    const result = await prisma.$transaction(
      (tx) => removeStockBucket(tx, key, { id: authUser.id, name: authUser.fullName || authUser.username }),
      STOCK_TRANSACTION_OPTIONS,
    );
    return NextResponse.json({ success: true, data: result });
  } catch (error: any) {
    if (error instanceof FabricStockError) {
      return NextResponse.json(fabricStockErrorBody(error), { status: 400 });
    }
    console.error('Error removing fabric stock:', error);
    return NextResponse.json({ error: error.message || 'Failed to remove stock' }, { status: 500 });
  }
}
