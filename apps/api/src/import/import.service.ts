import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ReceiptImportStatus, ReceiptLineStatus, Unit } from '@prisma/client';
import { HouseholdAccessService } from '../households/household-access.service';
import { formatLotUnit, parseUnitWithLabel } from '../inventory/unit.util';
import { JobsService } from '../jobs/jobs.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ApplyReceiptImportDto,
  CreateReceiptImageDto,
  CreateReceiptImportDto,
  ReviewReceiptLineDto,
} from './import.dto';

interface IngestOcrLine {
  rawLabel: string;
  parsedName: string;
  quantity: number;
  unit?: string;
  priceCents?: number | null;
  currency?: string | null;
}

@Injectable()
export class ImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HouseholdAccessService,
    private readonly jobs: JobsService,
  ) {}

  private get ingestUrl(): string | null {
    const raw = process.env.INGEST_URL?.trim();
    return raw ? raw.replace(/\/+$/, '') : null;
  }

  async lookupBarcode(householdId: string, userId: string, code: string) {
    await this.access.requireMembership(householdId, userId);
    const trimmed = code.trim();
    if (!trimmed) {
      throw new BadRequestException('Barcode code is required');
    }

    const base = this.ingestUrl;
    if (!base) {
      return { found: false, code: trimmed, source: 'fallback' as const };
    }

    try {
      const res = await fetch(
        `${base}/barcode/lookup?code=${encodeURIComponent(trimmed)}`,
        { signal: AbortSignal.timeout(2500) },
      );
      if (!res.ok) {
        return { found: false, code: trimmed, source: 'fallback' as const };
      }
      const data = (await res.json()) as {
        found?: boolean;
        code?: string;
        name?: string;
        category?: string;
        unit?: string;
        emoji?: string;
      };
      return {
        found: Boolean(data.found),
        code: data.code || trimmed,
        ...(data.found
          ? {
              name: data.name,
              category: data.category,
              unit: data.unit,
              emoji: data.emoji,
            }
          : {}),
        source: 'ingest' as const,
      };
    } catch {
      return { found: false, code: trimmed, source: 'fallback' as const };
    }
  }

  async list(householdId: string, userId: string) {
    await this.access.requireMembership(householdId, userId);
    return this.prisma.receiptImport.findMany({
      where: { householdId },
      include: {
        store: { select: { id: true, name: true } },
        lines: { orderBy: { id: 'asc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createReceipt(userId: string, dto: CreateReceiptImportDto) {
    await this.access.requireMembership(dto.householdId, userId);

    if (dto.storeId) {
      const store = await this.prisma.store.findUnique({ where: { id: dto.storeId } });
      if (!store || store.householdId !== dto.householdId) {
        throw new BadRequestException('Referenced store does not belong to this household');
      }
    }

    const created = await this.prisma.receiptImport.create({
      data: {
        householdId: dto.householdId,
        storeId: dto.storeId,
        uploadedByUserId: userId,
        rawText: dto.rawText,
        status: ReceiptImportStatus.PENDING,
      },
    });

    const jobInfo = await this.jobs.enqueueReceiptImport(created.id);
    return { import: created, job: jobInfo };
  }

  async createReceiptImage(userId: string, dto: CreateReceiptImageDto) {
    await this.access.requireMembership(dto.householdId, userId);

    if (dto.storeId) {
      const store = await this.prisma.store.findUnique({ where: { id: dto.storeId } });
      if (!store || store.householdId !== dto.householdId) {
        throw new BadRequestException('Referenced store does not belong to this household');
      }
    }

    let extractedText = '';
    let ocrLines: IngestOcrLine[] = [];
    let ingestUsed = false;

    const base = this.ingestUrl;
    if (base) {
      try {
        const res = await fetch(`${base}/ocr/receipt`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: dto.filename,
            contentType: dto.contentType,
            imageBase64: dto.imageBase64,
          }),
          signal: AbortSignal.timeout(35000),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            rawText?: string;
            lines?: IngestOcrLine[];
          };
          extractedText = data.rawText || '';
          ocrLines = Array.isArray(data.lines) ? data.lines : [];
          ingestUsed = true;
        }
      } catch {
        // Fallback to creating a pending import for manual review
      }
    }

    const created = await this.prisma.receiptImport.create({
      data: {
        householdId: dto.householdId,
        storeId: dto.storeId,
        uploadedByUserId: userId,
        rawText: extractedText || `[Uploaded ${dto.filename}]`,
        status:
          ocrLines.length > 0
            ? ReceiptImportStatus.PARSED
            : ReceiptImportStatus.PENDING,
        lines:
          ocrLines.length > 0
            ? {
                create: ocrLines.map((l) => {
                  const parsedUnit = l.unit
                    ? parseUnitWithLabel(l.unit)
                    : { unit: Unit.PIECE, unitLabel: null };
                  return {
                    rawLabel: l.rawLabel,
                    parsedName: l.parsedName,
                    quantity: new Prisma.Decimal(l.quantity > 0 ? l.quantity : 1),
                    unit: parsedUnit.unit,
                    unitLabel: parsedUnit.unitLabel,
                    priceCents:
                      typeof l.priceCents === 'number' &&
                      Number.isFinite(l.priceCents) &&
                      l.priceCents >= 0
                        ? Math.round(l.priceCents)
                        : null,
                    currency: l.currency ? l.currency.trim().toUpperCase() : null,
                    status: ReceiptLineStatus.PENDING,
                  };
                }),
              }
            : undefined,
      },
      include: {
        store: { select: { id: true, name: true } },
        lines: true,
      },
    });

    return { import: created, ingestUsed };
  }

  async reviewLine(
    importId: string,
    lineId: string,
    userId: string,
    dto: ReviewReceiptLineDto,
  ) {
    const line = await this.prisma.receiptLine.findUnique({
      where: { id: lineId },
      include: { receiptImport: { select: { id: true, householdId: true } } },
    });
    if (!line || line.receiptImportId !== importId) {
      throw new NotFoundException('Receipt line not found');
    }
    await this.access.requireMembership(line.receiptImport.householdId, userId);

    if (line.status === ReceiptLineStatus.CONFIRMED) {
      throw new ConflictException('Confirmed receipt lines cannot be modified');
    }

    const parsedUnit =
      dto.unit !== undefined ? parseUnitWithLabel(dto.unit) : undefined;

    return this.prisma.receiptLine.update({
      where: { id: lineId },
      data: {
        ...(dto.parsedName !== undefined ? { parsedName: dto.parsedName.trim() } : {}),
        ...(dto.quantity !== undefined ? { quantity: new Prisma.Decimal(dto.quantity) } : {}),
        ...(parsedUnit !== undefined
          ? { unit: parsedUnit.unit, unitLabel: parsedUnit.unitLabel }
          : {}),
        ...(dto.priceCents !== undefined ? { priceCents: dto.priceCents } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
    });
  }

  async apply(importId: string, userId: string, dto: ApplyReceiptImportDto) {
    const imp = await this.prisma.receiptImport.findUnique({
      where: { id: importId },
      include: { lines: true },
    });
    if (!imp) {
      throw new NotFoundException('Receipt import not found');
    }
    await this.access.requireMembership(imp.householdId, userId);

    const requestedIds = dto.lineIds?.length ? [...new Set(dto.lineIds)] : null;
    if (requestedIds) {
      const lineMap = new Map(imp.lines.map((l) => [l.id, l]));
      for (const id of requestedIds) {
        if (!lineMap.has(id)) {
          throw new BadRequestException(`Receipt line ${id} does not belong to this import`);
        }
      }
    }

    const pendingLines = imp.lines.filter(
      (l) =>
        l.status === ReceiptLineStatus.PENDING &&
        (!requestedIds || requestedIds.includes(l.id)),
    );

    if (pendingLines.length === 0) {
      throw new ConflictException('No pending receipt lines to apply');
    }

    const appliedItems = await this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const line of pendingLines) {
        const claimed = await tx.receiptLine.updateMany({
          where: {
            id: line.id,
            receiptImportId: imp.id,
            status: ReceiptLineStatus.PENDING,
          },
          data: { status: ReceiptLineStatus.CONFIRMED },
        });
        if (claimed.count === 0) {
          continue;
        }

        const unit = line.unit ?? Unit.PIECE;
        const existingItem = await tx.inventoryItem.findFirst({
          where: {
            householdId: imp.householdId,
            name: { equals: line.parsedName.trim(), mode: 'insensitive' },
          },
          select: { id: true, name: true },
        });

        let item;
        if (existingItem) {
          await tx.inventoryLot.create({
            data: {
              inventoryItemId: existingItem.id,
              quantity: line.quantity,
              unit,
              unitLabel: line.unitLabel,
            },
          });
          item = await tx.inventoryItem.findUniqueOrThrow({
            where: { id: existingItem.id },
            include: { lots: true },
          });
        } else {
          item = await tx.inventoryItem.create({
            data: {
              householdId: imp.householdId,
              storeId: imp.storeId,
              name: line.parsedName.trim(),
              category: 'Other',
              lots: {
                create: {
                  quantity: line.quantity,
                  unit,
                  unitLabel: line.unitLabel,
                },
              },
            },
            include: { lots: true },
          });
        }

        if (line.priceCents !== null && line.priceCents >= 0) {
          await tx.priceObservation.create({
            data: {
              householdId: imp.householdId,
              storeId: imp.storeId ?? null,
              inventoryItemId: item.id,
              itemName: item.name,
              priceCents: line.priceCents,
              currency: line.currency || 'USD',
              unit: formatLotUnit(unit, line.unitLabel),
            },
          });
        }

        await tx.receiptLine.update({
          where: { id: line.id },
          data: { inventoryItemId: item.id },
        });
        results.push(item);
      }

      if (results.length === 0) {
        throw new ConflictException('Selected receipt lines were already applied');
      }

      const remainingPending = await tx.receiptLine.count({
        where: { receiptImportId: imp.id, status: ReceiptLineStatus.PENDING },
      });

      await tx.receiptImport.update({
        where: { id: imp.id },
        data: {
          status:
            remainingPending === 0
              ? ReceiptImportStatus.APPLIED
              : ReceiptImportStatus.REVIEWED,
        },
      });

      return results;
    });

    return { appliedCount: appliedItems.length, items: appliedItems };
  }
}
