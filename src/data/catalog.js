import { newRoutine, newSection, newActivity, newSet } from '../core/model.js'

function exercise(id, name, category, muscles, equipment, description, instructions, alternatives = []) {
  return { id, name, category, muscles, equipment, description, instructions, alternatives, difficulty: 'Beginner', images: [`/media/${id}-start.png`, `/media/${id}-end.png`] }
}
export const library = [
  exercise('squat', 'Bodyweight squat', 'Strength', ['Legs', 'Glutes'], ['None'], 'A squat using your own body weight.', ['Stand with feet comfortably apart.', 'Bend your hips and knees together to lower.', 'Press through your feet to stand tall.'], ['Reverse lunge']),
  exercise('pushup', 'Push-up', 'Strength', ['Chest', 'Arms', 'Core'], ['None'], 'A floor press using your own body weight.', ['Start with hands below your shoulders and legs extended.', 'Bend your elbows to lower your chest.', 'Press back to your starting position.'], ['Incline push-up']),
  exercise('plank', 'Forearm plank', 'Strength', ['Core', 'Shoulders'], ['None'], 'A timed hold supported on your forearms and toes.', ['Place elbows under your shoulders.', 'Extend your legs and maintain a steady torso.', 'Breathe normally throughout the hold.'], ['Dead bug']),
  exercise('lunge', 'Reverse lunge', 'Strength', ['Legs', 'Glutes'], ['None'], 'A step-back lunge performed one side at a time.', ['Step back with one foot.', 'Bend both knees and lower toward the floor.', 'Press through the front foot and return to standing.'], ['Bodyweight squat']),
  exercise('bridge', 'Glute bridge', 'Strength', ['Glutes', 'Legs'], ['Mat'], 'A hip lift from a supine position.', ['Lie on your back with knees bent and feet planted.', 'Lift your hips while keeping your upper back on the floor.', 'Lower under control.']),
  exercise('walk', 'Brisk walk', 'Cardio', ['Legs'], ['None'], 'Walk at a steady, comfortable pace.', ['Stand tall with shoulders relaxed.', 'Take even steps and let your arms swing naturally.', 'Maintain your chosen pace or distance.']),
  exercise('rotation', 'Standing rotation', 'Mobility', ['Core', 'Back'], ['None'], 'A gentle standing rotation through the upper body.', ['Stand with feet about hip width apart.', 'Turn your chest to one side within a comfortable range.', 'Return to center and repeat on the other side.']),
  exercise('calf', 'Calf raise', 'Strength', ['Legs'], ['None'], 'A standing heel lift.', ['Stand with your feet comfortably apart.', 'Lift both heels while keeping your weight centered.', 'Lower your heels with control.']),
]
const entry = (index, mode, count, target, restSet = 30) => ({
  ...newActivity(library[index], mode), restSet,
  sets: Array.from({ length: count }, () => ({ ...newSet(mode), ...target })),
})
export const templates = [
  {
    id: 'full-body', name: 'Full Body Essentials', category: 'Strength', cover: '/media/training-studio.jpg',
    description: 'A balanced, no-equipment session for your whole body.',
    make: () => [
      { ...newSection('Get moving'), activities: [entry(5, 'duration', 1, { seconds: 60 })] },
      { ...newSection('Strength work'), activities: [entry(0, 'reps', 3, { reps: 12 }), entry(1, 'reps', 3, { reps: 8 }), entry(2, 'duration', 2, { seconds: 30 })] },
    ],
  },
  {
    id: 'mobility', name: 'Everyday Mobility', category: 'Mobility', cover: '',
    description: 'A short sequence to move through a comfortable range.',
    make: () => [{ ...newSection('Mobility flow'), rounds: 2, activities: [entry(6, 'reps', 1, { reps: 8 }), entry(4, 'reps', 1, { reps: 10 }), entry(7, 'reps', 1, { reps: 12 })] }],
  },
  {
    id: 'walking', name: 'Walking Intervals', category: 'Cardio', cover: '',
    description: 'Alternate a timed brisk walk with a recovery interval.',
    make: () => [{ ...newSection('Walking intervals'), rounds: 4, restRound: 45, activities: [entry(5, 'duration', 1, { seconds: 120 })] }],
  },
]
export function fromTemplate(template) {
  return { ...newRoutine(), name: template.name, description: template.description, cover: template.cover, sections: template.make(), source: template.id }
}
