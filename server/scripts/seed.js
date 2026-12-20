// npm run seed: wipes the database and loads demo users, services and incidents.
// Incidents are built by replaying real transitions through planTransition,
// so their timelines and timestamps follow the same rules as the API.

const mongoose = require('mongoose');
const config = require('../src/config');
const User = require('../src/models/User');
const Service = require('../src/models/Service');
const Incident = require('../src/models/Incident');
const { planTransition } = require('../src/domain/lifecycle');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const USERS = [
  { name: 'Asha Rao', email: 'asha@example.com' },
  { name: 'Ben Okafor', email: 'ben@example.com' },
  { name: 'Chen Li', email: 'chen@example.com' },
  { name: 'Diego Alvarez', email: 'diego@example.com' },
];

const SERVICES = ['Checkout API', 'Auth Service', 'Search', 'Notifications'];

// Each story: when it was created (ago), and steps [minutesAfterCreate, to, actorIndex, text]
const STORIES = [
  {
    title: 'Checkout returns 502 for 20% of requests', severity: 'SEV1', service: 0, reporter: 1, ago: 2 * DAY,
    description: 'Spike in 502s from the payments gateway after the 14:00 deploy.',
    steps: [[4, 'acknowledged', 0], [10, 'investigating', 0, 'Rolling back deploy 4821'], [35, 'mitigated', 0, 'Rollback complete, errors back to baseline'], [90, 'resolved', 0, 'Bad connection-pool config in deploy 4821; fixed and redeployed']],
  },
  {
    title: 'Login latency above 3s at p95', severity: 'SEV2', service: 1, reporter: 2, ago: 5 * DAY,
    description: 'Auth p95 latency alert fired in ap-south-1.',
    steps: [[12, 'acknowledged', 2], [20, 'investigating', 2], [180, 'resolved', 2, 'Redis node failover; added a replica and alerting on memory']],
  },
  {
    title: 'Search results missing new products', severity: 'SEV3', service: 2, reporter: 3, ago: 9 * DAY,
    steps: [[45, 'acknowledged', 3], [60, 'investigating', 3], [300, 'mitigated', 3, 'Manual reindex triggered'], [400, 'investigating', 3, 'Index lag came back'], [1500, 'resolved', 3, 'Indexer cron was paused; re-enabled and added a lag monitor']],
  },
  {
    title: 'Push notifications delayed by 10 minutes', severity: 'SEV3', service: 3, reporter: 0, ago: 3 * HOUR,
    description: 'Queue depth growing on the notifications worker.',
    steps: [[6, 'acknowledged', 1], [15, 'investigating', 1, 'Scaling workers from 2 to 6']],
  },
  {
    title: 'Password reset emails not arriving', severity: 'SEV2', service: 1, reporter: 3, ago: 40 * MIN,
    steps: [],
  },
  {
    title: 'Checkout page slow on mobile', severity: 'SEV4', service: 0, reporter: 2, ago: 1 * DAY,
    steps: [[30, 'acknowledged', 3], [50, 'investigating', 3], [240, 'mitigated', 3, 'Disabled heavy hero image via flag']],
  },
  {
    title: 'Duplicate order confirmation emails', severity: 'SEV3', service: 3, reporter: 1, ago: 12 * DAY,
    steps: [[20, 'resolved', 1, 'Known retry bug, already fixed in release 2.14'], [1440, 'investigating', 0, 'Reported again by two customers'], [1600, 'resolved', 0, 'Second retry path patched in 2.14.1']],
  },
  {
    title: 'Old search outage (outside the 30-day window)', severity: 'SEV2', service: 2, reporter: 0, ago: 45 * DAY,
    steps: [[5, 'acknowledged', 0], [10, 'investigating', 0], [120, 'resolved', 0, 'Disk full on search node']],
  },
];

function buildIncident(story, users, services, now) {
  const createdAt = new Date(now - story.ago);
  const reporter = users[story.reporter]._id;
  const doc = {
    title: story.title,
    description: story.description || '',
    severity: story.severity,
    status: 'triggered',
    service: services[story.service]._id,
    reporter,
    assignee: null,
    createdAt,
    updatedAt: createdAt,
    timeline: [{ type: 'created', to: 'triggered', message: story.title, actor: reporter, at: createdAt }],
  };

  for (const [minutes, to, actorIndex, text] of story.steps) {
    const at = new Date(createdAt.getTime() + minutes * MIN);
    const plan = planTransition(doc, { to, actorId: users[actorIndex]._id, note: text, resolutionSummary: text }, at);
    Object.assign(doc, plan.set);
    for (const key of Object.keys(plan.unset)) doc[key] = null;
    doc.timeline.push(...plan.timeline);
    doc.updatedAt = at;
  }
  return doc;
}

async function seed() {
  await mongoose.connect(config.mongoUri);
  console.log(`Seeding ${config.mongoUri}`);

  await Promise.all([User.deleteMany({}), Service.deleteMany({}), Incident.deleteMany({})]);
  await Promise.all([User.syncIndexes(), Service.syncIndexes(), Incident.syncIndexes()]);

  const users = await User.insertMany(USERS);
  const services = await Service.insertMany(SERVICES.map((name) => ({ name })));

  const now = Date.now();
  const incidents = STORIES.map((story) => buildIncident(story, users, services, now));
  // timestamps: false keeps our back-dated createdAt/updatedAt instead of "now".
  await Incident.insertMany(incidents, { timestamps: false });

  console.log(`Seeded ${users.length} users, ${services.length} services, ${incidents.length} incidents.`);
  await mongoose.disconnect();
}

seed().catch(async (err) => {
  console.error('Seed failed:', err.message);
  await mongoose.disconnect();
  process.exit(1);
});
