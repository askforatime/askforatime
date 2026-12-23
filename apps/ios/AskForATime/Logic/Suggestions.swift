import Foundation

/// Which open times the app offers first, the same rule on iPhone and Android: the first open
/// time of each day, then the second of each day, and so on, so the first few spread across
/// days. Shown three at a time, each page sorted by time.
enum Suggestions {
    static func order(_ slots: [Slot], zone: TimeZone) -> [Slot] {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        let days = Dictionary(grouping: slots.sorted { $0.start < $1.start }) {
            calendar.startOfDay(for: $0.start)
        }
        let ordered = days.keys.sorted().map { days[$0]! }
        var result: [Slot] = []
        var round = 0
        while result.count < slots.count {
            for day in ordered where round < day.count { result.append(day[round]) }
            round += 1
        }
        return result
    }

    /// The `page`th group of three, sorted by time. Empty when there are no more.
    static func page(_ ordered: [Slot], _ page: Int, size: Int = 3) -> [Slot] {
        let from = page * size
        guard from < ordered.count else { return [] }
        return Array(ordered[from..<min(from + size, ordered.count)]).sorted { $0.start < $1.start }
    }
}
