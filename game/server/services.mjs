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

// Arena-Discovery für den Web-Prozess: findet laufende Arena-Instanzen über ihren EC2-Tag
// (z. B. Role=arena) und liefert sie im Format von config/arenas.json.
// Namen bleiben stabil: Jede Instanz behält ihre Nummer, solange sie läuft; freie Nummern
// werden wiederverwendet. So heissen zwei Arenas nie gleich ("Arena 1", "Arena 2", ...).
export async function createEc2Discovery({ region = 'us-east-1', tag = 'Role=arena', port = 3000, ec2 } = {}) {
  const [tagKey, tagValue] = tag.split('=');
  if (!tagKey || !tagValue) throw new Error('ARENA_DISCOVERY_TAG muss Key=Value sein');
  const sdk = await import('@aws-sdk/client-ec2');
  ec2 ||= new sdk.EC2Client({ region });
  const numbers = new Map();
  const discover = async () => {
    const instances = [];
    let NextToken;
    do {
      const response = await ec2.send(new sdk.DescribeInstancesCommand({
        Filters: [{ Name: 'tag:' + tagKey, Values: [tagValue] }, { Name: 'instance-state-name', Values: ['running'] }], NextToken,
      }));
      for (const reservation of response.Reservations || []) for (const instance of reservation.Instances || []) {
        if (instance.InstanceId && instance.PrivateIpAddress) instances.push(instance);
      }
      NextToken = response.NextToken;
    } while (NextToken);
    instances.sort((a, b) => new Date(a.LaunchTime || 0) - new Date(b.LaunchTime || 0) || a.InstanceId.localeCompare(b.InstanceId));
    const running = new Set(instances.map(i => i.InstanceId));
    for (const id of numbers.keys()) if (!running.has(id)) numbers.delete(id);
    for (const instance of instances) {
      if (numbers.has(instance.InstanceId)) continue;
      const used = new Set(numbers.values());
      let number = 1;
      while (used.has(number)) number++;
      numbers.set(instance.InstanceId, number);
    }
    return instances
      .map(i => ({ id: i.InstanceId, name: 'Arena ' + numbers.get(i.InstanceId), endpoint: `http://${i.PrivateIpAddress}:${port}`, number: numbers.get(i.InstanceId) }))
      .sort((a, b) => a.number - b.number)
      .map(({ number, ...arena }) => arena);
  };
  discover.close = () => ec2?.destroy?.();
  return discover;
}
