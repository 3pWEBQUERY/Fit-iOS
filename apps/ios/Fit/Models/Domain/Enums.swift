import Foundation

enum MealType: String, Codable, CaseIterable, Identifiable, Sendable {
    case breakfast = "BREAKFAST"
    case lunch = "LUNCH"
    case dinner = "DINNER"
    case snack = "SNACK"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .breakfast: return "Frühstück"
        case .lunch: return "Mittagessen"
        case .dinner: return "Abendessen"
        case .snack: return "Snacks"
        }
    }
}

enum FoodSource: String, Codable, Sendable {
    case openFoodFacts = "OFF"
    case custom = "CUSTOM"
    case admin = "ADMIN"
}

enum Sex: String, Codable, CaseIterable, Identifiable, Sendable {
    case female = "FEMALE"
    case male = "MALE"
    case diverse = "DIVERSE"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .female: return "Weiblich"
        case .male: return "Männlich"
        case .diverse: return "Divers"
        }
    }
}

enum ActivityLevel: String, Codable, CaseIterable, Identifiable, Sendable {
    case sedentary = "SEDENTARY"
    case light = "LIGHT"
    case moderate = "MODERATE"
    case active = "ACTIVE"
    case veryActive = "VERY_ACTIVE"

    var id: String { rawValue }

    /// Faktor auf den Grundumsatz (PAL).
    var factor: Double {
        switch self {
        case .sedentary: return 1.2
        case .light: return 1.375
        case .moderate: return 1.55
        case .active: return 1.725
        case .veryActive: return 1.9
        }
    }

    var title: String {
        switch self {
        case .sedentary: return "Kaum aktiv"
        case .light: return "Leicht aktiv"
        case .moderate: return "Mässig aktiv"
        case .active: return "Sehr aktiv"
        case .veryActive: return "Extrem aktiv"
        }
    }

    var detail: String {
        switch self {
        case .sedentary: return "Sitzende Tätigkeit, kaum Sport"
        case .light: return "Leichte Bewegung an 1 bis 3 Tagen pro Woche"
        case .moderate: return "Sport an 3 bis 5 Tagen pro Woche"
        case .active: return "Intensiver Sport an 6 bis 7 Tagen pro Woche"
        case .veryActive: return "Körperliche Arbeit und tägliches Training"
        }
    }
}

enum Goal: String, Codable, CaseIterable, Identifiable, Sendable {
    case lose = "LOSE"
    case maintain = "MAINTAIN"
    case gain = "GAIN"

    var id: String { rawValue }

    /// Tägliche Anpassung gegenüber dem Erhaltungsbedarf in kcal.
    var calorieAdjustment: Double {
        switch self {
        case .lose: return -500
        case .maintain: return 0
        case .gain: return 300
        }
    }

    var title: String {
        switch self {
        case .lose: return "Abnehmen"
        case .maintain: return "Gewicht halten"
        case .gain: return "Zunehmen"
        }
    }
}

enum MuscleGroup: String, Codable, CaseIterable, Identifiable, Sendable {
    case chest = "CHEST"
    case back = "BACK"
    case shoulders = "SHOULDERS"
    case biceps = "BICEPS"
    case triceps = "TRICEPS"
    case forearms = "FOREARMS"
    case core = "CORE"
    case glutes = "GLUTES"
    case quadriceps = "QUADRICEPS"
    case hamstrings = "HAMSTRINGS"
    case calves = "CALVES"
    case fullBody = "FULL_BODY"
    case cardio = "CARDIO"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .chest: return "Brust"
        case .back: return "Rücken"
        case .shoulders: return "Schultern"
        case .biceps: return "Bizeps"
        case .triceps: return "Trizeps"
        case .forearms: return "Unterarme"
        case .core: return "Rumpf"
        case .glutes: return "Gesäss"
        case .quadriceps: return "Oberschenkel vorne"
        case .hamstrings: return "Oberschenkel hinten"
        case .calves: return "Waden"
        case .fullBody: return "Ganzkörper"
        case .cardio: return "Ausdauer"
        }
    }

    /// Bezeichnung für einen Rohwert vom Server; unbekannte Werte bleiben lesbar.
    static func title(forRaw raw: String) -> String {
        MuscleGroup(rawValue: raw)?.title ?? "Sonstige"
    }
}

enum GuideCategory: String, Codable, CaseIterable, Identifiable, Sendable {
    case weightLoss = "WEIGHT_LOSS"
    case muscleGain = "MUSCLE_GAIN"
    case recovery = "RECOVERY"
    case nutrition = "NUTRITION"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .weightLoss: return "Abnehmen"
        case .muscleGain: return "Muskelaufbau"
        case .recovery: return "Regeneration"
        case .nutrition: return "Ernährung"
        }
    }
}

enum PostKind: String, Codable, CaseIterable, Sendable {
    case text = "TEXT"
    case macros = "MACROS"
    case waterStreak = "WATER_STREAK"
    case weightMilestone = "WEIGHT_MILESTONE"
    case workout = "WORKOUT"
    case achievement = "ACHIEVEMENT"
    case duel = "DUEL"
}

enum ChallengeMetric: String, Codable, CaseIterable, Identifiable, Sendable {
    case trackingDays = "TRACKING_DAYS"
    case waterGoalDays = "WATER_GOAL_DAYS"
    case workouts = "WORKOUTS"
    case trainingVolumeKg = "TRAINING_VOLUME_KG"

    var id: String { rawValue }

    /// Worum es in einem Wettkampf mit dieser Kennzahl geht.
    var title: String {
        switch self {
        case .trackingDays: return "Tage mit erfasstem Essen"
        case .waterGoalDays: return "Tage mit erreichtem Wasserziel"
        case .workouts: return "Abgeschlossene Workouts"
        case .trainingVolumeKg: return "Bewegtes Gewicht"
        }
    }

    var unit: String {
        switch self {
        case .trackingDays, .waterGoalDays: return "Tage"
        case .workouts: return "Workouts"
        case .trainingVolumeKg: return "kg"
        }
    }
}

enum ReportReason: String, Codable, CaseIterable, Identifiable, Sendable {
    case spam = "SPAM"
    case harassment = "HARASSMENT"
    case inappropriate = "INAPPROPRIATE"
    case dangerousAdvice = "DANGEROUS_ADVICE"
    case other = "OTHER"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .spam: return "Spam oder Werbung"
        case .harassment: return "Belästigung oder Beleidigung"
        case .inappropriate: return "Unangemessener Inhalt"
        case .dangerousAdvice: return "Gefährlicher Gesundheitstipp"
        case .other: return "Etwas anderes"
        }
    }
}

enum ReportTarget: String, Codable, Sendable {
    case post = "POST"
    case comment = "COMMENT"
    case user = "USER"
}
