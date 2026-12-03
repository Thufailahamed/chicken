import type { Db } from '../db';
import { all, first } from '../db';
import { addDays } from '../lib/time';

/**
 * Predictive analytics grounded strictly in historical records.
 * Never fabricates projections when historical sample sizes are below minimum thresholds.
 */
export async function predictiveAnalytics(db: Db, org: string, today: string) {
  const histBatches = await all<{ growth_days: number; avg_live_g: number | null }>(
    db,
    `SELECT CAST(julianday(COALESCE(p.last_proc_date, b.completed_at, b.created_at)) - julianday(b.purchase_date) + b.age_days_at_purchase AS INTEGER) AS growth_days,
            p.avg_live_g
       FROM chicken_batches b
       LEFT JOIN (
         SELECT pi.batch_id, MAX(ps.session_date) AS last_proc_date,
                CAST(SUM(pi.live_weight_g) / NULLIF(SUM(pi.quantity), 0) AS INTEGER) AS avg_live_g
           FROM processing_items pi JOIN processing_sessions ps ON ps.id = pi.session_id
          WHERE ps.org_id = ? AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = 'processing' AND r.source_id = ps.id)
          GROUP BY pi.batch_id
       ) p ON p.batch_id = b.id
      WHERE b.org_id = ? AND (b.status = 'completed' OR p.last_proc_date IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = 'purchase' AND r.source_id = b.purchase_id)`,
    org,
    org,
  );

  const activeBatches = await all<{ id: string; batch_no: string; purchase_date: string; age_days_at_purchase: number; expected_growth_days: number; remaining: number }>(
    db,
    `SELECT * FROM (
       SELECT b.id, b.batch_no, b.purchase_date, b.age_days_at_purchase, b.expected_growth_days,
              COALESCE((SELECT SUM(m.quantity) FROM chicken_movements m WHERE m.batch_id = b.id), 0) AS remaining
         FROM chicken_batches b
        WHERE b.org_id = ? AND b.status = 'active'
     ) WHERE remaining > 0
     ORDER BY purchase_date`,
    org,
  );

  const totalActiveBirds = activeBatches.reduce((s, b) => s + b.remaining, 0);

  // Feed consumption over last 14 days
  const feed14 = await first<{ total_milli: number | null; days_logged: number }>(
    db,
    `SELECT SUM(quantity_milli) AS total_milli, COUNT(DISTINCT record_date) AS days_logged
       FROM feed_consumption_records
      WHERE org_id = ? AND record_date BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = 'feed' AND r.source_id = feed_consumption_records.id)`,
    org,
    addDays(today, -13),
    today,
  );

  // Mortality trend: last 7 days vs prior 23 days
  const mort7 = await first<{ qty: number | null }>(
    db,
    `SELECT SUM(total_quantity) AS qty FROM mortality_records
      WHERE org_id = ? AND record_date BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = 'mortality' AND r.source_id = mortality_records.id)`,
    org,
    addDays(today, -6),
    today,
  );
  const mort30 = await first<{ qty: number | null }>(
    db,
    `SELECT SUM(total_quantity) AS qty FROM mortality_records
      WHERE org_id = ? AND record_date BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM reversals r WHERE r.source_type = 'mortality' AND r.source_id = mortality_records.id)`,
    org,
    addDays(today, -29),
    today,
  );

  // Expected collections in next 30 days from open credit sales
  const openReceivables = await first<{ due_14_cents: number | null; due_30_cents: number | null }>(
    db,
    `SELECT SUM(CASE WHEN COALESCE(s.due_date, s.sale_date) <= ? THEN rem ELSE 0 END) AS due_14_cents,
            SUM(CASE WHEN COALESCE(s.due_date, s.sale_date) <= ? THEN rem ELSE 0 END) AS due_30_cents
       FROM (
         SELECT s.id, s.due_date, s.sale_date,
                s.total_cents - COALESCE((SELECT SUM(a.amount_cents) FROM settlement_allocations a
                  WHERE a.document_id = s.id AND NOT EXISTS (SELECT 1 FROM reversals x WHERE x.source_type = 'settlement' AND x.source_id = a.settlement_id)), 0) AS rem
           FROM sales s
          WHERE s.org_id = ? AND NOT EXISTS (SELECT 1 FROM reversals x WHERE x.source_type = 'sale' AND x.source_id = s.id)
       ) s WHERE rem > 0`,
    addDays(today, 14),
    addDays(today, 30),
    org,
  );

  const validGrowth = histBatches.filter((b) => b.growth_days >= 20 && b.growth_days <= 90);
  const validWeights = histBatches.filter((b) => (b.avg_live_g ?? 0) > 0);
  const hasBatchHistory = validGrowth.length >= 2;
  const avgGrowthDays = hasBatchHistory ? Math.round(validGrowth.reduce((s, b) => s + b.growth_days, 0) / validGrowth.length) : null;
  const avgLiveWeightG = validWeights.length >= 2 ? Math.round(validWeights.reduce((s, b) => s + (b.avg_live_g ?? 0), 0) / validWeights.length) : null;

  const hasFeedHistory = (feed14?.days_logged ?? 0) >= 3 && (feed14?.total_milli ?? 0) > 0;
  const dailyFeedMilli = hasFeedHistory ? Math.round((feed14?.total_milli ?? 0) / 14) : null;

  return {
    asOf: today,
    isProjection: true,
    minimumSamples: {
      historicalBatchesCount: validGrowth.length,
      requiredBatches: 2,
      feedDaysLogged14d: feed14?.days_logged ?? 0,
      requiredFeedDays: 3,
    },
    batchProjections: hasBatchHistory
      ? activeBatches.map((b) => {
          const daysToReady = Math.max(0, (avgGrowthDays ?? b.expected_growth_days) - b.age_days_at_purchase);
          return {
            batchId: b.id,
            batchNo: b.batch_no,
            remainingBirds: b.remaining,
            predictedProcessingDate: addDays(b.purchase_date, daysToReady),
            predictedLiveWeightG: avgLiveWeightG ? avgLiveWeightG * b.remaining : null,
          };
        })
      : [],
    feedForecast: {
      sufficientData: hasFeedHistory,
      dailyFeedMilli,
      next7DaysMilli: dailyFeedMilli !== null ? dailyFeedMilli * 7 : null,
      next30DaysMilli: dailyFeedMilli !== null ? dailyFeedMilli * 30 : null,
      activeBirds: totalActiveBirds,
    },
    mortalityTrend: {
      last7Days: mort7?.qty ?? 0,
      last30Days: mort30?.qty ?? 0,
      avgDaily7d: Number((((mort7?.qty ?? 0) / 7)).toFixed(2)),
      avgDaily30d: Number((((mort30?.qty ?? 0) / 30)).toFixed(2)),
    },
    cashFlowForecast: {
      expectedReceivables14dCents: openReceivables?.due_14_cents ?? 0,
      expectedReceivables30dCents: openReceivables?.due_30_cents ?? 0,
    },
  };
}
