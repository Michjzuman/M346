import { randomUUID } from 'node:crypto';

export async function readMetadata(fetcher = fetch) {
  // Ein gemeinsames Zeitbudget: Lokal darf IMDS den Start höchstens eine Sekunde verzögern.
  const signal = AbortSignal.timeout(1000);
  const base = 'http://169.254.169.254/latest/';
  try {
    const tokenResponse = await fetcher(base + 'api/token', { method: 'PUT', signal, headers: { 'X-aws-ec2-metadata-token-ttl-seconds': '21600' } });
    if (!tokenResponse.ok) throw new Error('Kein IMDSv2-Token');
    const headers = { 'X-aws-ec2-metadata-token': await tokenResponse.text() };
    const read = async path => {
      const response = await fetcher(base + 'meta-data/' + path, { headers, signal });
      if (!response.ok) throw new Error('Keine Metadaten');
      return (await response.text()).trim();
    };
    const [instanceId, availabilityZone] = await Promise.all([read('instance-id'), read('placement/availability-zone')]);
    return { instanceId, availabilityZone };
  } catch { return { instanceId: 'local', availabilityZone: 'local' }; }
}

export function arenaIdentity(metadata, id = 'local') {
  let hash = 0;
  for (const char of metadata.instanceId === 'local' ? id : metadata.instanceId) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  const palette = [
    ['Limette', '#b5ed72'], ['Lagune', '#77d8e8'], ['Lavendel', '#b3a0ff'],
    ['Aprikose', '#ffb27d'], ['Koralle', '#fa91af'], ['Sonne', '#f0d96f'],
  ];
  const [colorName, color] = palette[hash % palette.length];
  return { ...metadata, id, colorName, color, hue: hash % 360 };
}

export async function createCloudServices({ enableMetrics = false, highscoreTable = '', instanceId = 'local', region = 'us-east-1', cloudwatch, dynamodb } = {}) {
  let PutMetricDataCommand, PutCommand, ScanCommand;
  if (enableMetrics) {
    const sdk = await import('@aws-sdk/client-cloudwatch');
    PutMetricDataCommand = sdk.PutMetricDataCommand;
    cloudwatch ||= new sdk.CloudWatchClient({ region });
  }
  if (highscoreTable) {
    const sdk = await import('@aws-sdk/lib-dynamodb');
    PutCommand = sdk.PutCommand; ScanCommand = sdk.ScanCommand;
    if (!dynamodb) {
      const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
      dynamodb = sdk.DynamoDBDocumentClient.from(new DynamoDBClient({ region }));
    }
  }
  return {
    highscoresEnabled: Boolean(highscoreTable),
    async publishPlayers(count) {
      if (!enableMetrics) return;
      await cloudwatch.send(new PutMetricDataCommand({ Namespace: 'CloudArena', MetricData: [{
        MetricName: 'PlayersOnline', Dimensions: [{ Name: 'InstanceId', Value: instanceId }], Value: count, Unit: 'Count',
      }] }));
    },
    async recordScore(score) {
      if (!highscoreTable) return;
      await dynamodb.send(new PutCommand({ TableName: highscoreTable, Item: { id: randomUUID(), ...score, createdAt: new Date().toISOString() } }));
    },
    async highscores() {
      if (!highscoreTable) return [];
      // Die vorgegebene Tabelle hat nur den PK "id": daher alle Seiten scannen, dann Top 10 bestimmen.
      // Für grosse Datenmengen später einen Ranglisten-Index ergänzen; eine einzelne Scan-Seite wäre nicht global korrekt.
      let key, top = [];
      do {
        const response = await dynamodb.send(new ScanCommand({ TableName: highscoreTable, Limit: 500, ...(key ? { ExclusiveStartKey: key } : {}) }));
        top = top.concat(response.Items || []).sort((a, b) => b.score - a.score).slice(0, 10);
        key = response.LastEvaluatedKey;
      } while (key);
      return top;
    },
    close() { cloudwatch?.destroy?.(); dynamodb?.destroy?.(); },
  };
}
