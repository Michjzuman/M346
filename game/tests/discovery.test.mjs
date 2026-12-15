import test from 'node:test';
import assert from 'node:assert/strict';
import { createEc2Discovery } from '../server/services.mjs';
import { createGameServer } from '../server/app.mjs';

// EC2-Testadapter: liefert die aktuell "laufenden" Instanzen, verteilt auf zwei Seiten.
const fakeEc2 = instances => ({
  calls: [],
  send(command) {
    this.calls.push(command.input);
    const all = instances().map(([id, ip, minute]) => ({ InstanceId: id, PrivateIpAddress: ip, LaunchTime: new Date(Date.UTC(2026, 0, 1, 0, minute)) }));
    const half = Math.ceil(all.length / 2);
    return command.input.NextToken ? { Reservations: [{ Instances: all.slice(half) }] } : { Reservations: [{ Instances: all.slice(0, half) }], NextToken: all.length > half ? 'page2' : undefined };
  },
});

test('EC2-Discovery filtert nach Tag und vergibt eindeutige, stabile Arena-Namen', async () => {
  let running = [['i-bbb', '10.0.0.2', 2], ['i-aaa', '10.0.0.1', 1]];
  const ec2 = fakeEc2(() => running);
  const discover = await createEc2Discovery({ tag: 'Role=arena', port: 3000, ec2 });
  assert.deepEqual(await discover(), [
    { id: 'i-aaa', name: 'Arena 1', endpoint: 'http://10.0.0.1:3000', launchedAt: Date.UTC(2026, 0, 1, 0, 1) },
    { id: 'i-bbb', name: 'Arena 2', endpoint: 'http://10.0.0.2:3000', launchedAt: Date.UTC(2026, 0, 1, 0, 2) },
  ]);
  assert.deepEqual(ec2.calls[0].Filters, [{ Name: 'tag:Role', Values: ['arena'] }, { Name: 'instance-state-name', Values: ['running'] }]);
  // Arena 1 fällt weg, eine neue kommt dazu: Arena 2 behält ihren Namen, die neue bekommt die freie 1.
  running = [['i-bbb', '10.0.0.2', 2], ['i-ccc', '10.0.0.3', 3]];
  assert.deepEqual((await discover()).map(a => [a.id, a.name]), [['i-ccc', 'Arena 1'], ['i-bbb', 'Arena 2']]);
  await assert.rejects(createEc2Discovery({ tag: 'ohne-wert', ec2 }), /Key=Value/);
});

test('Web-Prozess übernimmt neu entdeckte Arenas ohne Neustart', async t => {
  const arena = await createGameServer({ mode: 'arena', metadata: { instanceId: 'i-arena', availabilityZone: 'local' }, foodCount: 10, botCount: 0, magnetBotCount: 0 });
  await arena.listen(0, '127.0.0.1');
  t.after(() => arena.close());
  let found = [];
  const web = await createGameServer({ mode: 'web', metadata: { instanceId: 'web', availabilityZone: 'local' }, discover: async () => found, discoveryInterval: 50 });
  await web.listen(0, '127.0.0.1');
  t.after(() => web.close());
  const url = `http://127.0.0.1:${web.http.address().port}`;
  assert.deepEqual((await (await fetch(url + '/api/arenas')).json()).arenas, []);
  found = [{ id: 'i-arena', name: 'Arena 1', endpoint: `http://127.0.0.1:${arena.http.address().port}` }];
  await new Promise(resolve => setTimeout(resolve, 150));
  const [listed] = (await (await fetch(url + '/api/arenas')).json()).arenas;
  assert.equal(listed.name, 'Arena 1');
  assert.equal(listed.online, true);
  assert.equal(listed.namespace, '/arena/i-arena');
});
