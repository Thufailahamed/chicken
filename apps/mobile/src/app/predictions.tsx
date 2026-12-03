import { Stack } from 'expo-router';
import { Card, Loading, Muted, Row, Screen, Stat, StatGrid } from '../components/ui';
import { kg, lkr, qty } from '../lib/format';
import { useApi } from '../lib/queries';

export default function Predictions() {
  const q = useApi<any>('/v1/analytics/predictions');
  const d = q.data;
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Forecasts & trends' }} />
      <Card title="Projection notice">
        <Muted>Values below are estimates derived strictly from your recorded history, separated from actual accounting results.</Muted>
      </Card>
      {q.isLoading || !d ? (
        <Loading />
      ) : (
        <>
          <StatGrid>
            <Stat label="Active birds" value={String(d.feedForecast.activeBirds)} />
            <Stat label="7d mortality / day" value={String(d.mortalityTrend.avgDaily7d)} />
            <Stat label="Due in 14 days" value={lkr(d.cashFlowForecast.expectedReceivables14dCents)} />
            <Stat label="Due in 30 days" value={lkr(d.cashFlowForecast.expectedReceivables30dCents)} />
          </StatGrid>
          <Card title="Feed demand forecast">
            {d.feedForecast.sufficientData ? (
              <>
                <Row left="Estimated daily feed" right={`${qty(d.feedForecast.dailyFeedMilli)} kg/day`} />
                <Row left="Next 7 days" right={`${qty(d.feedForecast.next7DaysMilli)} kg`} />
                <Row left="Next 30 days" right={`${qty(d.feedForecast.next30DaysMilli)} kg`} />
              </>
            ) : (
              <Muted>{`Insufficient feed history (${d.minimumSamples.feedDaysLogged14d}/${d.minimumSamples.requiredFeedDays} feed days logged in last 14 days).`}</Muted>
            )}
          </Card>
          <Card title="Batch processing projections">
            {d.batchProjections.length === 0 ? (
              <Muted>{`Need at least ${d.minimumSamples.requiredBatches} completed or processed batches (currently ${d.minimumSamples.historicalBatchesCount}) to project growth dates.`}</Muted>
            ) : (
              d.batchProjections.map((b: any) => (
                <Row
                  key={b.batchId}
                  left={`Batch ${b.batchNo} (${b.remainingBirds} birds)`}
                  sub={`Est. ready ${b.predictedProcessingDate}`}
                  right={b.predictedLiveWeightG ? `${kg(b.predictedLiveWeightG)} kg` : '—'}
                />
              ))
            )}
          </Card>
        </>
      )}
    </Screen>
  );
}
