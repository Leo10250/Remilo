import Foundation

enum WidgetProjectionChecks {
    @MainActor
    static func run() async throws {
        try projection()
        try await exactWidgetAction()
        try await profileActionsRecoverAndIsolateUndo()
        print("iOS widget snapshot, profile and action checks passed")
    }

    private static func projection() throws {
        let zone = TimeZone(identifier: "America/Los_Angeles")!
        let now = iosMillis(ISO8601DateFormatter().date(from: "2026-03-08T08:00:00Z")!)
        var state = IOSDatabase()
        state.reminders["past"] = record("past", alert: now - 1)
        state.reminders["postponed"] = record("postponed", alert: now - 1, next: now + 180_000_000)
        state.reminders["paused"] = record("paused", alert: now + 2_000)
        state.reminders["paused"]?.deliveryState = "Paused"
        state.reminders["today"] = record("today", alert: now + 3_600_000)
        state.reminders["future"] = record("future", alert: now + 86_400_000)
        state.reminders["second-future"] = record("second-future", alert: now + 2 * 86_400_000)
        state.reminders["test"] = record("test", alert: now + 1, isTest: true)
        state.reminders["routine"] = record("routine", alert: now + 1, routineID: "plan")
        state.reminders["complete"] = record("complete", alert: now + 1, completed: true)
        let step = IOSRoutineStep(
            id: "step", name: "Interval", target: "", notes: "private-step-note", illustration: nil,
            customImageId: "private-image", sharedStepId: nil,
            exerciseTarget: IOSExerciseTarget(sets: 3, duration: .init(value: 40, unit: "sec"))
        )
        let version = IOSRoutineVersion(
            effectiveDate: "2026-03-08", revision: 1, title: "Routine title", minutes: 600, mode: "Alarm",
            notes: "private-routine-note", sound: "system", vibration: false, listID: nil,
            authoringMode: "ByWeekday", presentationPreset: "Exercise",
            days: Array(repeating: IOSRoutineDay(exercises: [step]), count: 7)
        )
        state.routines["plan"] = IOSRoutinePlan(id: "plan", startsOn: "2026-03-08", versions: [version])
        var trashed = IOSRoutinePlan(id: "trashed", startsOn: "2026-03-08", versions: [version])
        trashed.state = "Trashed"
        state.routines["trashed"] = trashed
        let occurrence = RemiloIOSSeries.occurrenceID("plan", "2026-03-08")
        state.reminders[occurrence] = record(occurrence, alert: now + 1, routineID: "plan")
        state.routineSessions[occurrence] = IOSRoutineSession(
            routineID: "plan", occurrenceID: occurrence, date: "2026-03-08", versionRevision: 1, steps: [step]
        )
        let nextOccurrence = RemiloIOSSeries.occurrenceID("plan", "2026-03-09")
        state.reminders[nextOccurrence] = record(nextOccurrence, alert: now + 86_400_000, routineID: "plan")
        state.routineSessions[nextOccurrence] = IOSRoutineSession(
            routineID: "plan", occurrenceID: nextOccurrence, date: "2026-03-09", versionRevision: 1, steps: [step]
        )
        let profile = IOSWidgetProfile(id: UUID().uuidString, title: "Focus", routineID: "plan")
        let snapshot = RemiloIOSWidgetProjection.snapshot(state, at: now, in: zone, language: "zh-Hans", profiles: [profile])
        assert(snapshot.date == "2026-03-08")
        assert(snapshot.dayEndsAtMs - snapshot.dayStartsAtMs == 23 * 60 * 60 * 1_000)
        assert(snapshot.isCurrent(at: iosDate(now), in: zone))
        assert(!snapshot.isCurrent(at: iosDate(snapshot.dayEndsAtMs), in: zone))
        assert(!snapshot.isCurrent(at: iosDate(now), in: TimeZone(identifier: "America/New_York")!))
        assert(snapshot.reminderCount == 2 && snapshot.reminders.map(\.id) == ["past", "today"])
        assert(snapshot.routines.map(\.id) == ["plan"])
        assert(snapshot.routines.first?.occurrenceID == occurrence)
        assert(snapshot.routines.first?.current?.target == "3 组 × 40 秒")
        assert(snapshot.profiles?.first?.done != nil)

        let timeline = snapshot.timelineDays(at: iosDate(now), in: zone)
        assert(timeline.map(\.date) == ["2026-03-08", "2026-03-09", "2026-03-10"])
        assert(timeline[1].dayStartsAtMs == snapshot.dayEndsAtMs)
        assert(timeline[1].dayEndsAtMs == timeline[2].dayStartsAtMs)
        assert(timeline[1].reminders.map(\.id) == ["past", "today", "future"])
        assert(timeline[2].reminders.map(\.id) == ["past", "today", "future", "second-future", "postponed"])
        assert(timeline[2].reminders.last?.overdueAtMs == now + 180_000_000)
        assert(timeline[1].routines.first?.current?.name == "Interval")
        assert(timeline[1].routines.first?.occurrenceID == nil && timeline[1].routines.first?.revision == nil)
        assert(timeline[1].profiles?.first?.id == profile.id && timeline[1].profiles?.first?.done == nil)
        assert(timeline[1].profiles?.first?.undo == nil && timeline[1].profiles?.first?.retry == nil)
        assert(snapshot.timelineDays(at: iosDate(snapshot.dayEndsAtMs), in: zone).map(\.date) == ["2026-03-09", "2026-03-10"])
        assert(snapshot.timelineDays(at: iosDate(timeline[2].dayEndsAtMs), in: zone).isEmpty)
        assert(snapshot.timelineDays(at: iosDate(now), in: TimeZone(identifier: "America/New_York")!).isEmpty)
        var gapped = snapshot
        gapped.upcomingDays = [snapshot.upcomingDays![1]]
        assert(gapped.timelineDays(at: iosDate(now), in: zone).map(\.date) == ["2026-03-08"])
        let fall = iosMillis(ISO8601DateFormatter().date(from: "2026-11-01T07:00:00Z")!)
        let fallSnapshot = RemiloIOSWidgetProjection.snapshot(IOSDatabase(), at: fall, in: zone, language: "en")
        assert(fallSnapshot.dayEndsAtMs - fallSnapshot.dayStartsAtMs == 25 * 60 * 60 * 1_000)

        // Purged dates have no rows. The widget must not recover steps from the plan template.
        var purged = state
        for id in [occurrence, nextOccurrence] {
            purged.reminders.removeValue(forKey: id)
            purged.routineSessions.removeValue(forKey: id)
        }
        purged.purgedLocalOccurrences = [occurrence, nextOccurrence]
        purged.routines["plan"]?.portableExclusions = [
            "imported": IOSPortableExclusion(segmentID: "imported", nominalSlot: "2026-03-10T10:00"),
        ]
        var staleProfile = profile
        staleProfile.pending = snapshot.profiles?.first?.done
        let purgedSnapshot = RemiloIOSWidgetProjection.snapshot(
            purged, at: now, in: zone, language: "en", profiles: [staleProfile]
        )
        let purgedTimeline = purgedSnapshot.timelineDays(at: iosDate(now), in: zone)
        assert(purgedTimeline.count == 3)
        for day in purgedTimeline {
            let routine = day.routines.first!
            assert(routine.state == .unavailable && routine.current == nil && routine.nextName == nil)
            assert(routine.total == 0 && routine.done == 0 && routine.occurrenceID == nil && routine.revision == nil)
            assert(day.profiles?.first?.retry == nil && day.profiles?.first?.done == nil && day.profiles?.first?.undo == nil)
        }

        let bytes = try JSONEncoder().encode(snapshot)
        let text = String(decoding: bytes, as: UTF8.self)
        assert(!text.contains("private"))
        let decoded = try JSONDecoder().decode(RemiloWidgetSnapshot.self, from: bytes)
        assert(decoded == snapshot)
        var legacy = try JSONSerialization.jsonObject(with: bytes) as! [String: Any]
        legacy.removeValue(forKey: "upcomingDays")
        let old = try JSONDecoder().decode(RemiloWidgetSnapshot.self, from: JSONSerialization.data(withJSONObject: legacy))
        assert(old.timelineDays(at: iosDate(now), in: zone).map(\.date) == ["2026-03-08"])
        let group = "group.com.remilo.app.widgets"
        assert(RemiloWidgetSnapshotFile.appGroup(sideloadedGroups: nil) == group)
        assert(RemiloWidgetSnapshotFile.appGroup(sideloadedGroups: [group + ".A1B2C3D4E5"]) == group + ".A1B2C3D4E5")
        assert(RemiloWidgetSnapshotFile.appGroup(sideloadedGroups: [group + ".INVALID", "group.other.app"]) == nil)
        assert(RemiloWidgetSnapshotFile.appGroup(sideloadedGroups: [group + ".A1B2C3D4E5", group + ".F1G2H3I4J5"]) == nil)
    }

    @MainActor
    private static func exactWidgetAction() async throws {
        let store = FixtureStore()
        defer { store.remove() }
        let engine = store.engine()
        let zone = TimeZone.current
        let today = RemiloIOSRoutineAuthoring.localDate(Date(), in: zone)
        let days = (0..<7).map { day -> [String: Any] in
            [
                "type": "Exercises",
                "exercises": [
                    ["id": "first-\(day)", "name": "Private first", "target": "", "notes": ""],
                    ["id": "second-\(day)", "name": "Private second", "target": "", "notes": ""],
                ],
            ]
        }
        let created = try await engine.apply([
            "kind": "CreateRoutine", "startsOn": today, "operationId": "create-widget-routine",
            "title": "Private routine", "mode": "None", "minutes": 720,
            "days": days,
        ])
        precondition(created["status"] as? String == "Applied", "Routine fixture was rejected: \(created["errorCode"] ?? "unknown")")
        let now = iosMillis(Date())
        let projected = try RemiloIOSWidgetProjection.snapshot(store.load(), at: now, in: zone, language: "en").routines[0]
        let first = RemiloWidgetDoneAction(
            occurrenceID: projected.occurrenceID!, date: today, revision: projected.revision!, stepID: projected.current!.id
        )!
        precondition(Set(first.command.keys) == [
            "kind", "operationId", "occurrenceId", "date", "stepId", "expectedRevision", "completed",
        ])
        precondition(RemiloWidgetDoneAction(occurrenceID: "invalid", date: today, revision: 0, stepID: "first") == nil)
        precondition(RemiloWidgetDoneAction(occurrenceID: first.occurrenceID, date: "not-a-date", revision: 0, stepID: "first") == nil)
        precondition(RemiloWidgetDoneAction(occurrenceID: first.occurrenceID, date: "2026-02-31", revision: 0, stepID: "first") == nil)
        let result = try await engine.apply(first.command)
        precondition(result["status"] as? String == "Applied")

        let restarted = store.engine()
        let replay = try await restarted.apply(first.command)
        precondition(replay["status"] as? String == "Applied")
        let afterReplay = try store.load()
        let session = afterReplay.routineSessions[first.occurrenceID]!
        precondition(session.changes.count == 1 && session.changes.first?.id == first.operationID)
        let secondID = session.steps[1].id
        let stale = RemiloWidgetDoneAction(occurrenceID: first.occurrenceID, date: today, revision: first.revision, stepID: secondID)!
        let rejected = try await restarted.apply(stale.command)
        precondition(rejected["errorCode"] as? String == "STALE_REVISION")
        let wrongDate = try RemiloIOSRoutineAuthoring.date(today, plusDays: -1)
        let oldDay = RemiloWidgetDoneAction(occurrenceID: first.occurrenceID, date: wrongDate, revision: session.revision, stepID: secondID)!
        let expired = try await restarted.apply(oldDay.command)
        precondition(expired["errorCode"] as? String == "STALE_DATE")

        let second = RemiloWidgetDoneAction(occurrenceID: first.occurrenceID, date: today, revision: session.revision, stepID: secondID)!
        precondition(first.operationID != second.operationID && stale.operationID != second.operationID)
        store.interruptNextWrite = true
        do {
            _ = try await restarted.apply(second.command)
            preconditionFailure("Expected an interrupted widget write")
        } catch FixtureStore.Failure.writeInterrupted {}
        let retried = try await restarted.apply(second.command)
        precondition(retried["status"] as? String == "Applied")
        let complete = try store.load()
        precondition(complete.reminders[first.occurrenceID]?.completed == true)
        precondition(complete.routineSessions[first.occurrenceID]?.changes.map(\.id) == [first.operationID, second.operationID])
    }

    @MainActor
    private static func profileActionsRecoverAndIsolateUndo() async throws {
        let engineStore = FixtureStore()
        defer { engineStore.remove() }
        let engine = engineStore.engine()
        let profileStore = ProfileFixture()
        var profiles = profileStore.coordinator(engine: engine)
        let zone = TimeZone.current
        let today = RemiloIOSRoutineAuthoring.localDate(Date(), in: zone)
        let days = (0..<7).map { day -> [String: Any] in
            [
                "type": "Exercises",
                "exercises": [
                    ["id": "first-\(day)", "name": "First", "target": "", "notes": ""],
                    ["id": "second-\(day)", "name": "Second", "target": "", "notes": ""],
                ],
            ]
        }
        let created = try await engine.apply([
            "kind": "CreateRoutine", "startsOn": today, "operationId": "create-profile-routine",
            "title": "Routine", "mode": "None", "minutes": 720, "days": days,
        ])
        let routine = created["routine"] as! [String: Any]
        let routineID = routine["id"] as! String
        let a = UUID().uuidString
        let b = UUID().uuidString
        _ = try await profiles.save(id: a, title: "A", routineID: routineID, expectedRevision: 0)
        _ = try await profiles.save(id: b, title: "B", routineID: routineID, expectedRevision: 0)
        let replayedProfile = try await profiles.save(id: a, title: "A", routineID: routineID, expectedRevision: 0)
        precondition(replayedProfile["revision"] as? Int == 1)

        func projected(_ id: String) throws -> RemiloWidgetSnapshot.Profile {
            let snapshot = try RemiloIOSWidgetProjection.snapshot(
                engineStore.load(), at: iosMillis(Date()), in: zone, language: "en", profiles: profiles.profiles()
            )
            return snapshot.profiles!.first { $0.id == id }!
        }
        let first = try projected(a).done!
        precondition(RemiloWidgetProfileAction.decode(token: first.token!) == first)
        precondition(RemiloWidgetProfileAction.decode(token: String(repeating: "X", count: 4_097)) == nil)
        engineStore.interruptNextWrite = true
        do {
            _ = try await profiles.perform(first)
            preconditionFailure("Expected interrupted routine write")
        } catch FixtureStore.Failure.writeInterrupted {}
        profiles = profileStore.coordinator(engine: engineStore.engine())
        try await profiles.reconcile()
        let waiting = try projected(a)
        precondition(waiting.retry == first && waiting.done == nil && waiting.undo == nil)
        let beforeRetry = try engineStore.load()
        precondition(beforeRetry.routineSessions[first.occurrenceID]?.done.isEmpty == true)

        profileStore.interruptAcknowledgement = true
        do {
            _ = try await profiles.perform(waiting.retry!)
            preconditionFailure("Expected interrupted profile acknowledgement")
        } catch ProfileFixture.Failure.writeInterrupted {}
        profiles = profileStore.coordinator(engine: engineStore.engine())
        try await profiles.reconcile()
        let afterRecovery = try projected(a)
        precondition(afterRecovery.retry == nil && afterRecovery.undo?.undoOperationID == first.operationID)
        let committed = try engineStore.load()
        precondition(committed.routineSessions[first.occurrenceID]?.changes.map(\.id) == [first.operationID])
        let other = try projected(b)
        precondition(other.undo == nil)
        let forged = RemiloWidgetProfileAction(
            profileID: b, profileRevision: 1, occurrenceID: first.occurrenceID, date: today,
            sessionRevision: 1, stepID: first.stepID, undoOperationID: first.operationID
        )
        let rejected = try await profiles.perform(forged)
        precondition(rejected["errorCode"] as? String == "STALE_WIDGET")

        _ = try await profiles.save(id: a, title: "Renamed", routineID: routineID, expectedRevision: 1)
        let renamed = try projected(a)
        precondition(renamed.undo?.undoOperationID == first.operationID && renamed.done?.profileRevision == 2)
        let second = renamed.done!
        _ = try await profiles.perform(second)
        let finished = try engineStore.load()
        precondition(finished.reminders[first.occurrenceID]?.completed == true)
        let undo = try projected(a).undo!
        precondition(undo.undoOperationID == second.operationID)
        let undone = try await profiles.perform(undo)
        precondition(undone["status"] as? String == "Applied")
        let reopened = try engineStore.load()
        precondition(reopened.routineSessions[first.occurrenceID]?.done == Set([first.stepID]))

        // An external check on the same step supersedes that widget's older completion.
        let externalEngine = engineStore.engine()
        let session = reopened.routineSessions[first.occurrenceID]!
        for (index, done) in [false, true].enumerated() {
            _ = try await externalEngine.apply([
                "kind": "SetRoutineExercise", "operationId": "app-\(index)",
                "occurrenceId": session.occurrenceID, "date": today, "stepId": first.stepID,
                "expectedRevision": session.revision + index, "completed": done,
            ])
        }
        profiles = profileStore.coordinator(engine: externalEngine)
        let corrected = try projected(a)
        precondition(corrected.undo == nil)
        engineStore.interruptNextWrite = true
        do {
            _ = try await profiles.perform(corrected.done!)
            preconditionFailure("Expected a pending action before midnight")
        } catch FixtureStore.Failure.writeInterrupted {}
        let tomorrow = try RemiloIOSRoutineAuthoring.date(today, plusDays: 1)
        let tomorrowMs = try RemiloIOSRoutineAuthoring.time(tomorrow, minutes: 0, in: zone)
        try await profiles.reconcile(now: iosDate(tomorrowMs), zone: zone)
        let expired = try projected(a)
        precondition(expired.retry == nil)
        let afterExpiry = try engineStore.load()
        precondition(afterExpiry.receipts[corrected.done!.operationID] == nil)
        try await profiles.remove(id: a, expectedRevision: 2)
        let replay = try await profiles.perform(first)
        precondition(replay["status"] as? String == "Applied")
        let retired = try await profiles.perform(corrected.done!)
        precondition(retired["errorCode"] as? String == "STALE_WIDGET")
    }

    @MainActor
    private final class ProfileFixture {
        enum Failure: Error { case writeInterrupted }
        var bytes: Data?
        var interruptAcknowledgement = false

        func coordinator(engine: RemiloIOSEngine) -> RemiloIOSWidgetProfiles {
            RemiloIOSWidgetProfiles(engine: engine, load: {
                guard let bytes = self.bytes else { return IOSWidgetProfileDatabase() }
                return try JSONDecoder().decode(IOSWidgetProfileDatabase.self, from: bytes)
            }, save: { state in
                if self.interruptAcknowledgement && state.profiles.values.allSatisfy({ $0.pending == nil }) {
                    self.interruptAcknowledgement = false
                    throw Failure.writeInterrupted
                }
                self.bytes = try JSONEncoder().encode(state)
            })
        }
    }

    private static func record(
        _ id: String, alert: Int64, next: Int64? = nil, isTest: Bool = false, routineID: String? = nil, completed: Bool = false
    ) -> IOSReminder {
        IOSReminder(
            id: id, title: id, notes: "private-reminder-note", eventStartMs: alert,
            eventEndMs: alert + 60_000, dueAtMs: alert, alarmAtMs: alert,
            zoneID: "America/Los_Angeles", mode: "Alarm", allDay: false, dueLinked: true, alarmLinked: true,
            routineID: routineID, completed: completed, nextAlertMs: next, isTest: isTest
        )
    }
}
