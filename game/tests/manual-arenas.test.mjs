import test from 'node:test';
import assert from 'node:assert/strict';
import { createArenaManager } from '../server/services.mjs';
import { createGameServer } from '../server/app.mjs';

// Testadapter für Auto Scaling: eine alte und eine aktuelle Gruppe.
const fakeAutoscaling = () => ({
  desired: 0, instances: [], terminated: [],
  async send(command) {
    const name = command.constructor.name, input = command.input;
    await new Promise(resolve => setTimeout(resolve, 5));
    if (name === 'DescribeAutoScalingGroupsCommand') {
      assert.deepEqual(input.Filters, [{ Name: 'tag:ArenaPool', Values: ['manual'] }]);
      return { AutoScalingGroups: [
        { AutoScalingGroupName: 'alt', CreatedTime: new Date(1), DesiredCapacity: 3, MaxSize: 5 },
        { AutoScalingGroupName: 'neu', CreatedTime: new Date(2), DesiredCapacity: this.desired, MaxSize: 5, Instances: this.instances },
      ] };
    }
    if (name === 'SetDesiredCapacityCommand') { assert.equal(input.AutoScalingGroupName, 'neu'); this.desired = input.DesiredCapacity; }
    else if (name === 'TerminateInstanceInAutoScalingGroupCommand') { assert.equal(input.ShouldDecrementDesiredCapacity, true); this.terminated.push(input.InstanceId); this.desired--; }
    else assert.fail(name);
    return {};
  },
});

test('Höchstens 5 manuelle Arenas, auch bei gleichzeitigen Klicks', async () => {
  const aws = fakeAutoscaling(), manager = await createArenaManager({ autoscaling: aws });
  const results = await Promise.allSettled(Array.from({ length: 8 }, () => manager.create()));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 5);
  assert.equal(results.at(-1).reason.status, 409);
  assert.deepEqual(await manager.status(), { count: 5, max: 5 });
});

test('Entfernt nur leere manuelle Arenas', async () => {
  const aws = fakeAutoscaling(), manager = await createArenaManager({ autoscaling: aws });
  aws.desired = 2; aws.instances = [{ InstanceId: 'i-voll', LifecycleState: 'InService' }, { InstanceId: 'i-leer', LifecycleState: 'InService' }];
  assert.deepEqual(await manager.removeEmpty(['i-auto', 'i-leer']), { count: 1, max: 5 });
  assert.deepEqual(aws.terminated, ['i-leer']);
  await assert.rejects(manager.removeEmpty(['i-auto']), { status: 409 });
});

test('Lobby verlangt den Admin-Schlüssel und zeigt die Anzahl', async t => {
  const start = async options => {
    const web = await createGameServer({ mode: 'web', metadata: { instanceId: 'web', availabilityZone: 'local' }, demoControls: false, arenaManager: await createArenaManager({ autoscaling: fakeAutoscaling() }), ...options });
    await web.listen(0, '127.0.0.1'); t.after(() => web.close());
    return `http://127.0.0.1:${web.http.address().port}/api/arenas`;
  };
  const url = await start({ adminKey: 'geheim-123456' });
  assert.deepEqual((await (await fetch(url)).json()).manual, { count: 0, max: 5 });
  assert.equal((await fetch(url, { method: 'POST' })).status, 401);
  assert.equal((await fetch(url, { method: 'POST', headers: { 'x-admin-key': 'falsch' } })).status, 401);
  const created = await fetch(url, { method: 'POST', headers: { 'x-admin-key': 'geheim-123456' } });
  assert.deepEqual(await created.json(), { manual: { count: 1, max: 5 } });
  assert.deepEqual((await (await fetch(url)).json()).manual, { count: 1, max: 5 });
  const open = await start({ adminKey: '' });
  assert.equal((await (await fetch(open)).json()).manual, undefined);
  assert.equal((await fetch(open, { method: 'POST' })).status, 403);
});
