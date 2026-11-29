import Foundation
import Observation

/// Aktionen und Pausen-Timer eines Workouts.
@MainActor
@Observable
final class WorkoutViewModel {
    static let restPresets = [60, 90, 120, 180]

    /// Ende der laufenden Pause oder `nil`.
    private(set) var restEndsAt: Date?
    private(set) var restDuration: TimeInterval = 0
    var defaultRestSeconds = 90

    private var restTask: Task<Void, Never>?

    var isResting: Bool { restEndsAt != nil }

    func remainingRest(at date: Date = Date()) -> TimeInterval {
        guard let restEndsAt else { return 0 }
        return max(0, restEndsAt.timeIntervalSince(date))
    }

    func startRest(seconds: Int? = nil) {
        let duration = TimeInterval(seconds ?? defaultRestSeconds)
        restDuration = duration
        schedule(until: Date().addingTimeInterval(duration))
    }

    func extendRest(by seconds: Int) {
        guard let restEndsAt else { return }
        restDuration += TimeInterval(seconds)
        schedule(until: restEndsAt.addingTimeInterval(TimeInterval(seconds)))
    }

    func cancelRest() {
        restTask?.cancel()
        restTask = nil
        restEndsAt = nil
    }

    private func schedule(until end: Date) {
        restTask?.cancel()
        restEndsAt = end
        restTask = Task { [weak self] in
            let wait = end.timeIntervalSinceNow
            if wait > 0 {
                try? await Task.sleep(for: .seconds(wait))
            }
            guard !Task.isCancelled else { return }
            self?.restEndsAt = nil
            Haptics.success()
        }
    }

    // MARK: - Workout bearbeiten

    func startWorkout(environment: AppEnvironment) -> WorkoutRecord {
        let workout = WorkoutRecord(name: "Workout", day: Day.today(), startedAt: Date())
        environment.store.context.insert(workout)
        environment.store.markChanged(.workout, id: workout.id)
        environment.sync.localDataChanged()
        return workout
    }

    func addExercise(_ exercise: ExerciseRecord, to workout: WorkoutRecord, environment: AppEnvironment) {
        let store = environment.store
        let position = (store.exercises(workoutID: workout.id).map(\.position).max() ?? -1) + 1
        let item = WorkoutExerciseRecord(
            workoutID: workout.id, exerciseID: exercise.id, exerciseName: exercise.name, position: position
        )
        store.context.insert(item)
        store.markChanged(.workoutExercise, id: item.id)
        addSet(to: item, environment: environment)
    }

    func addSet(to item: WorkoutExerciseRecord, environment: AppEnvironment) {
        let store = environment.store
        let existing = store.sets(workoutExerciseID: item.id)
        let last = existing.last
        // Der neue Satz übernimmt Gewicht und Wiederholungen des vorherigen.
        let set = ExerciseSetRecord(
            workoutExerciseID: item.id,
            workoutID: item.workoutID,
            position: (existing.map(\.position).max() ?? -1) + 1,
            reps: last?.reps,
            weightKg: last?.weightKg
        )
        store.context.insert(set)
        store.markChanged(.exerciseSet, id: set.id)
        environment.sync.localDataChanged()
    }

    func setChanged(_ set: ExerciseSetRecord, environment: AppEnvironment) {
        environment.store.markChanged(.exerciseSet, id: set.id)
        environment.sync.localDataChanged()
    }

    func toggleCompleted(_ set: ExerciseSetRecord, environment: AppEnvironment) {
        set.completed.toggle()
        setChanged(set, environment: environment)
        if set.completed {
            Haptics.tap()
            startRest()
        }
    }

    func deleteSet(_ set: ExerciseSetRecord, environment: AppEnvironment) {
        environment.store.markDeleted(.exerciseSet, id: set.id)
        environment.store.context.delete(set)
        environment.sync.localDataChanged()
    }

    func deleteExercise(_ item: WorkoutExerciseRecord, environment: AppEnvironment) {
        environment.store.deleteWorkoutExercise(item)
        environment.sync.localDataChanged()
    }

    func finish(_ workout: WorkoutRecord, environment: AppEnvironment) {
        workout.finishedAt = Date()
        cancelRest()
        environment.store.markChanged(.workout, id: workout.id)
        environment.sync.localDataChanged()
        Haptics.success()
    }

    func workoutChanged(_ workout: WorkoutRecord, environment: AppEnvironment) {
        environment.store.markChanged(.workout, id: workout.id)
        environment.sync.localDataChanged()
    }

    func delete(_ workout: WorkoutRecord, environment: AppEnvironment) {
        cancelRest()
        environment.store.deleteWorkout(workout)
        environment.sync.localDataChanged()
    }
}
