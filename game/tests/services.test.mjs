import test from 'node:test';
import assert from 'node:assert/strict';
const service = await import('../server/services.mjs').catch(() => ({}));

test('IMDSv2 nutzt Token und fällt bei nicht erreichbaren Metadaten auf local zurück', async () => {
  assert.equal(typeof service.readMetadata, 'function', 'IMDSv2-Abfrage fehlt');
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push({ url, options });
    return new Response(url.endsWith('token') ? 'token-test' : url.endsWith('instance-id') ? 'i-example' : 'us-east-1a');
  };
  const metadata = await service.readMetadata(fetcher);
  assert.equal(metadata.instanceId, 'i-example');
  assert.equal(metadata.availabilityZone, 'us-east-1a');
  assert.equal(calls[0].options.method, 'PUT');
  assert.equal(calls[1].options.headers['X-aws-ec2-metadata-token'], 'token-test');
  assert.deepEqual(await service.readMetadata(async () => { throw new Error('offline'); }), { instanceId: 'local', availabilityZone: 'local' });
});

test('Optionale AWS-Dienste sind ohne Umgebungsvariablen deaktiviert', async () => {
  assert.equal(typeof service.createCloudServices, 'function', 'Optionale AWS-Dienste fehlen');
  const cloud = await service.createCloudServices({});
  assert.equal(cloud.highscoresEnabled, false);
  await cloud.recordScore({ name: 'A', score: 100, arena: 'local' });
  assert.deepEqual(await cloud.highscores(), []);
});

test('CloudWatch- und DynamoDB-Payloads werden nur bei aktiviertem Feature gesendet (SDK-Testadapter)', async () => {
  assert.equal(typeof service.createCloudServices, 'function', 'Optionale AWS-Dienste fehlen');
  const metrics = [], writes = [];
  const cloud = await service.createCloudServices({
    enableMetrics: true, highscoreTable: 'scores', instanceId: 'i-test',
    cloudwatch: { send: async command => metrics.push(command.input) },
    dynamodb: { send: async command => {
      writes.push(command.input);
      return command.input.Limit ? { Items: [{ id: 'a', score: 500 }] } : {};
    } },
  });
  await cloud.publishPlayers(3);
  assert.equal(metrics[0].Namespace, 'CloudArena');
  assert.equal(metrics[0].MetricData[0].MetricName, 'PlayersOnline');
  assert.equal(metrics[0].MetricData[0].Value, 3);
  assert.deepEqual(metrics[0].MetricData[0].Dimensions, [{ Name: 'InstanceId', Value: 'i-test' }]);
  await cloud.recordScore({ name: 'Micha', score: 123, arena: 'i-test' });
  assert.equal(writes[0].TableName, 'scores');
  assert.equal(typeof writes[0].Item.id, 'string');
  assert.equal(writes[0].Item.score, 123);
  assert.equal((await cloud.highscores())[0].score, 500);
});
