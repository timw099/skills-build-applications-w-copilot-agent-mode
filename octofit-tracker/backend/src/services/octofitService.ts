import mongoose from 'mongoose';
import { Activity, Team, User, Workout } from '../models/index.js';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function isObjectId(value: unknown): value is string {
  return typeof value === 'string' && mongoose.isObjectIdOrHexString(value);
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Activity data is required');
  const body = input as Record<string, unknown>;
  const { userId, teamId, type, minutes } = body;

  if (!isObjectId(userId) || !isObjectId(teamId)) throw httpError(400, 'Valid userId and teamId are required');
  if (typeof type !== 'string' || !type.trim()) throw httpError(400, 'Activity type is required');
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1) {
    throw httpError(400, 'Minutes must be a positive integer');
  }

  const [user, team] = await Promise.all([
    User.findById(userId).lean(),
    Team.findById(teamId).lean(),
  ]);
  if (!user || !team) throw httpError(404, 'User or team not found');

  const activity = await Activity.create({
    user: user._id,
    team: team._id,
    type: type.trim(),
    minutes,
    points: minutes,
    occurredAt: new Date(),
  });
  return activity.toObject();
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(input: unknown) {
  if (!input || typeof input !== 'object') throw httpError(400, 'Team data is required');
  const body = input as Record<string, unknown>;
  if (typeof body.name !== 'string' || !body.name.trim()) throw httpError(400, 'Team name is required');
  if (typeof body.mascot !== 'string' || !body.mascot.trim()) throw httpError(400, 'Team mascot is required');

  const members = body.members ?? [];
  if (!Array.isArray(members) || !members.every(isObjectId)) {
    throw httpError(400, 'Team members must be valid user IDs');
  }
  if (members.length > 0) {
    const count = await User.countDocuments({ _id: { $in: members } });
    if (count !== members.length) throw httpError(404, 'One or more team members were not found');
  }

  const team = await Team.create({
    name: body.name.trim(),
    mascot: body.mascot.trim(),
    members,
  });
  return team.toObject();
}

export async function getLeaderboard() {
  const totals = await Activity.aggregate([
    { $group: { _id: '$team', totalPoints: { $sum: '$points' } } },
    { $sort: { totalPoints: -1 } },
  ]);
  const teams = await Team.find({ _id: { $in: totals.map((entry) => entry._id) } }).lean();
  const teamNames = new Map(teams.map((team) => [team._id.toString(), team.name]));
  return totals
    .map((entry, index) => ({
      teamName: teamNames.get(entry._id.toString()) ?? 'Unknown team',
      totalPoints: entry.totalPoints,
      rank: index + 1,
    }))
    .filter((entry) => entry.teamName !== 'Unknown team');
}

export async function suggestWorkouts(userEmail: string) {
  const user = await User.findOne({ email: userEmail.toLowerCase().trim() }).lean();
  if (!user) throw httpError(404, 'User not found');

  const recentActivity = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const goal = typeof user.fitnessGoal === 'string' ? user.fitnessGoal.toLowerCase() : '';
  const activityType = typeof recentActivity?.type === 'string' ? recentActivity.type.toLowerCase() : '';
  const focusFromActivity =
    activityType === 'run' || activityType === 'cycle' || activityType === 'walk'
      ? 'endurance'
      : activityType === 'strength'
        ? 'strength'
        : '';
  const focus = goal || focusFromActivity;

  let suggestions = await Workout.find(focus ? { focus } : {}).lean();
  if (suggestions.length === 0) suggestions = await Workout.find().lean();

  return suggestions.map((workout) => ({
    ...workout,
    reason: recentActivity
      ? `Based on your ${recentActivity.type} activity and ${goal || 'fitness'} goal`
      : `Based on your ${goal || 'recent'} fitness goal`,
  }));
}

export { User };
