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
      .map(i => ({ id: i.InstanceId, name: 'Arena ' + numbers.get(i.InstanceId), endpoint: `http://${i.PrivateIpAddress}:${port}`, launchedAt: new Date(i.LaunchTime || 0).getTime(), number: numbers.get(i.InstanceId) }))
      .sort((a, b) => a.number - b.number)
      .map(({ number, ...arena }) => arena);
  };
  discover.close = () => ec2?.destroy?.();
  return discover;
}

// Manuelle Arenas: eigene Auto Scaling Group ohne Scaling-Policy. Ihr max_size ist das Limit.
// Gefunden wird sie über ihren Tag; während eines Blue/Green-Deployments zählt die neueste.
export async function createArenaManager({ region = 'us-east-1', tag = 'ArenaPool=manual', autoscaling } = {}) {
  const [tagKey, tagValue] = tag.split('=');
  if (!tagKey || !tagValue) throw new Error('MANUAL_ARENA_TAG muss Key=Value sein');
  const sdk = await import('@aws-sdk/client-auto-scaling');
  autoscaling ||= new sdk.AutoScalingClient({ region });
  const fail = (status, message) => Object.assign(new Error(message), { status });
  const group = async () => {
    const { AutoScalingGroups = [] } = await autoscaling.send(new sdk.DescribeAutoScalingGroupsCommand({ Filters: [{ Name: 'tag:' + tagKey, Values: [tagValue] }] }));
    const found = AutoScalingGroups.filter(g => !g.Status).sort((a, b) => new Date(b.CreatedTime) - new Date(a.CreatedTime))[0];
    if (!found) throw fail(503, 'Keine Gruppe für manuelle Arenas gefunden');
    return found;
  };
  // Aufträge nacheinander ausführen: Zwei schnelle Klicks sollen zwei Arenas ergeben, nicht eine.
  let queue = Promise.resolve();
  const exclusive = task => { const result = queue.then(task); queue = result.catch(() => {}); return result; };
  return {
    async status() { const g = await group(); return { count: g.DesiredCapacity, max: g.MaxSize }; },
    create: () => exclusive(async () => {
      const g = await group();
      if (g.DesiredCapacity >= g.MaxSize) throw fail(409, `Höchstens ${g.MaxSize} manuelle Arenas möglich`);
      await autoscaling.send(new sdk.SetDesiredCapacityCommand({ AutoScalingGroupName: g.AutoScalingGroupName, DesiredCapacity: g.DesiredCapacity + 1, HonorCooldown: false }));
      return { count: g.DesiredCapacity + 1, max: g.MaxSize };
    }),
    // emptyIds: Instanz-IDs der Arenas, in denen gerade niemand spielt.
    removeEmpty: emptyIds => exclusive(async () => {
      const g = await group();
      const id = (g.Instances || []).filter(i => i.LifecycleState === 'InService').map(i => i.InstanceId).find(i => emptyIds.includes(i));
      if (!id) throw fail(409, 'Keine leere manuelle Arena vorhanden');
      await autoscaling.send(new sdk.TerminateInstanceInAutoScalingGroupCommand({ InstanceId: id, ShouldDecrementDesiredCapacity: true }));
      return { count: g.DesiredCapacity - 1, max: g.MaxSize };
    }),
    close() { autoscaling.destroy?.(); },
  };
}
