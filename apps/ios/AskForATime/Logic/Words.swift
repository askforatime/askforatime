import Foundation

/// How Tim words a booking. The same words as the Android app's Words.kt and Messages.kt.
enum Words {
    /// A service with no owner name set calls its owner "the organizer", which is no first name.
    static func greeting(_ owner: String?) -> String {
        guard let owner, !owner.isEmpty, owner != "the organizer" else { return "Hi" }
        return "Hi " + (owner.split(separator: " ").first.map(String.init) ?? owner)
    }

    /// "These suit you, Ivan".
    static func suits(_ owner: String?) -> String {
        let hi = greeting(owner)
        return hi == "Hi" ? "These suit you" : "These suit you, " + hi.dropFirst(3)
    }

    static func holder(_ booking: Booking) -> String {
        (booking.agent ?? "").isEmpty ? "An assistant" : booking.agent!
    }

    /// "By Claude", "On the web": how it was booked, as the Booked row says it.
    static func how(_ booking: Booking) -> String {
        let words = booked(booking).dropFirst("booked ".count)
        return words.prefix(1).uppercased() + words.dropFirst()
    }

    /// "booked by Claude", "booked in Slack".
    static func booked(_ booking: Booking) -> String {
        if let agent = booking.agent, !agent.isEmpty { return "booked by " + agent }
        switch booking.channel {
        case "web": return "booked on the web"
        case "slack": return "booked in Slack"
        default: return "booked by an assistant"
        }
    }

    static func waiting(_ booking: Booking, _ times: Times) -> String {
        let until = booking.confirmBy.map { " If not, it lets go " + times.when($0) + "." } ?? ""
        return booking.guestEmail + " confirms by email." + until
    }

    static func status(_ booking: Booking, _ times: Times) -> String {
        switch booking.status {
        case "awaiting_confirmation": return waiting(booking, times)
        case "confirmed": return "It’s on the calendar, and your guest has the invitation."
        case "pending": return "I’m putting it on the calendar now."
        case "rescheduling": return "I’m moving it now."
        case "cancelling": return "I’m cancelling it now."
        case "cancelled": return "This one was cancelled."
        case "expired": return "Nobody confirmed in time, so I let it go."
        default: return "Someone else took this time first."
        }
    }

    static func mood(_ booking: Booking) -> Mood {
        switch booking.status {
        case "confirmed": .booked
        case "awaiting_confirmation": .asking
        case "pending", "rescheduling", "cancelling": .checking
        default: .gone
        }
    }

    static func plan(_ plan: Plan) -> String {
        switch plan.status {
        case "trialing": "First month"
        case "active": "Active"
        case "past_due": "The last payment didn’t go through"
        case "canceled": "Ended"
        default: "No plan yet"
        }
    }

    static func planDates(_ plan: Plan, _ times: Times) -> String {
        if let ends = plan.ends { return "Until " + times.date(ends) }
        if let renews = plan.renews { return "Renews " + times.date(renews) }
        return "On my.askforatime.com"
    }

    /// What the owner's `bookings.agents` rule means, as a title and a detail.
    static func assistants(_ rule: String) -> (String, String) {
        switch rule {
        case "direct": ("Assistants book directly", "It goes straight onto your calendar")
        case "off": ("Assistants can’t book", "Guests book on the web")
        default: ("Assistants can hold times", "The guest confirms by email")
        }
    }

    /// "Weekdays 9 to 5, Central".
    static func hours(_ hours: Hours, _ times: Times) -> String {
        let weekdays = Array(Hours.allDays.prefix(5))
        let set = Set(hours.days)
        let days: String
        if set.isEmpty { days = "No days" }
        else if set == Set(Hours.allDays) { days = "Every day" }
        else if set == Set(weekdays) { days = "Weekdays" }
        else { days = Hours.allDays.filter(set.contains).map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined(separator: ", ") }
        let zone = TimeZone(identifier: hours.zone)?.localizedName(for: .generic, locale: times.locale)?
            .replacingOccurrences(of: " Time", with: "") ?? hours.zone
        return days + " " + times.hour(hours.start) + " to " + times.hour(hours.end) + ", " + zone
    }

    /// "30 min · 60 min".
    static func lengths(_ lengths: [Int]) -> String {
        lengths.sorted().map { "\($0) min" }.joined(separator: " · ")
    }

    static let wrongKey = "That key doesn’t open this link. Copy your owner key again."
    static let signedOut = "This phone was signed out. Please sign in again."
    static let taken = "One of those was just taken, so I looked again."
}

/// What the owner sends from their own chats and mail, in their own voice rather than Tim's.
enum Messages {
    static func invite(_ url: URL, count: Int) -> String {
        count == 1
            ? "Does this time work for you? Tap to book it: \(url.absoluteString)"
            : "Here are \(count) times that work for me. Pick one and it’s booked: \(url.absoluteString)"
    }

    static func link(_ url: URL) -> String { "Pick a time that suits you: \(url.absoluteString)" }

    static func move(_ booking: Booking, _ times: Times) -> String {
        "Something came up with our time on \(times.dayAndTime(booking.start)). Could you pick another one? \(booking.manageUrl.absoluteString)"
    }
}

/// What the share sheet's header says is being sent. Only the owner sees it.
enum ShareTitle {
    static let link = "Your booking link"

    static func invite(_ chosen: [Date], _ times: Times, now: Date = .now) -> String {
        if chosen.count == 1 { return times.dayAtTime(chosen[0]) }
        return "\(chosen.count) times: " + chosen.map { times.chip($0, now: now) }.joined(separator: ", ")
    }

    /// The short form, since iPhone Duo's sheet cuts a longer one off before the time.
    static func move(_ booking: Booking, _ times: Times, now: Date = .now) -> String {
        "Move " + times.chip(booking.start, now: now)
    }
}

/// Writes times the way this phone does, in the phone's own zone.
struct Times {
    var zone: TimeZone = .current
    var locale: Locale = .current

    private func format(_ date: Date, _ template: String) -> String {
        let f = DateFormatter()
        f.locale = locale
        f.timeZone = zone
        f.setLocalizedDateFormatFromTemplate(template)
        return f.string(from: date)
    }

    /// "Tue Dec 29", as the boards write it. The phone's own English form adds a comma.
    func day(_ at: Date) -> String {
        guard locale.language.languageCode == .english else { return format(at, "EEEMMMd") }
        let f = DateFormatter()
        f.locale = locale
        f.timeZone = zone
        f.dateFormat = "EEE MMM d"
        return f.string(from: at)
    }
    /// "12:30 PM", as this phone writes times.
    func time(_ at: Date) -> String { format(at, "jmm") }
    func dayAndTime(_ at: Date) -> String { day(at) + ", " + time(at) }
    /// "Wed Dec 23 at 3:30 PM".
    func dayAtTime(_ at: Date) -> String { day(at) + " at " + time(at) }
    /// "Dec 20, 2030".
    func date(_ at: Date) -> String { format(at, "MMMdyyyy") }

    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        return calendar
    }

    /// "Tue" within the coming week, "Tue Jan 15" after that.
    func shortDay(_ at: Date, now: Date = .now) -> String {
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: at)).day ?? 0
        return (0..<7).contains(days) ? format(at, "EEE") : day(at)
    }

    /// "Thu 3:00 PM", as the free-time chips and held cards say it.
    func chip(_ at: Date, now: Date = .now) -> String { shortDay(at, now: now) + " " + time(at) }

    /// "today at 5:00 PM", "tomorrow at 12:00 PM", "Thu at 3:00 PM".
    func when(_ at: Date, now: Date = .now) -> String {
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: at)).day ?? 0
        let day = days == 0 ? "today" : days == 1 ? "tomorrow" : shortDay(at, now: now)
        return day + " at " + time(at)
    }

    /// "9" for a whole hour on a 12-hour phone, else the clock as the phone writes it.
    func hour(_ text: String) -> String {
        let parts = text.split(separator: ":").compactMap { Int($0) }
        let twelve = DateFormatter.dateFormat(fromTemplate: "j", options: 0, locale: locale)?.contains("a") ?? false
        guard parts.count == 2, parts[1] == 0, twelve else { return clock(text) }
        let h = parts[0] % 12
        return String(h == 0 ? 12 : h)
    }
    func span(_ start: Date, _ end: Date) -> String { dayAndTime(start) + " to " + time(end) }

    /// A plain "09:00" as this phone writes it.
    func clock(_ text: String) -> String {
        let parts = text.split(separator: ":").compactMap { Int($0) }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        guard parts.count == 2, let date = calendar.date(from: DateComponents(hour: parts[0], minute: parts[1])) else { return text }
        return time(date)
    }
}
