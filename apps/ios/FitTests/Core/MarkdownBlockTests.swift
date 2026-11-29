import XCTest
#if canImport(Fit)
@testable import Fit
#else
@testable import FitCore
#endif

final class MarkdownBlockTests: XCTestCase {
    func testParsesTheStructuresUsedInGuides() {
        let markdown = """
        ## Richtwert

        Für Muskelaufbau sind **1,6 bis 2,2 g** Protein
        pro Kilogramm ein gut belegter Bereich.

        - Plane die Proteinquelle zuerst.
        - Ein Shake ist kein Muss.

        1. Erfassung prüfen
        2. Bewegung prüfen

        | Lebensmittel | Protein pro 100 g |
        | --- | --- |
        | Magerquark | 12 g |
        | Tofu | 13 g |
        Danach geht es normal weiter. 3.5 ist keine Aufzählung.
        """
        XCTAssertEqual(MarkdownBlock.parse(markdown), [
            .heading("Richtwert"),
            .paragraph("Für Muskelaufbau sind **1,6 bis 2,2 g** Protein pro Kilogramm ein gut belegter Bereich."),
            .bullet("Plane die Proteinquelle zuerst."),
            .bullet("Ein Shake ist kein Muss."),
            .numbered(1, "Erfassung prüfen"),
            .numbered(2, "Bewegung prüfen"),
            .table([["Lebensmittel", "Protein pro 100 g"], ["Magerquark", "12 g"], ["Tofu", "13 g"]]),
            .paragraph("Danach geht es normal weiter. 3.5 ist keine Aufzählung."),
        ])
    }

    func testEmptyInput() {
        XCTAssertEqual(MarkdownBlock.parse(""), [])
        XCTAssertEqual(MarkdownBlock.parse("\n\n  \n"), [])
    }

    /// Alle mitgelieferten Guides lassen sich in Blöcke zerlegen.
    func testBundledGuidesParse() throws {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("content/guides.json")
        guard let data = try? Data(contentsOf: url) else {
            throw XCTSkip("content/guides.json ist von hier aus nicht erreichbar")
        }
        let guides = try JSONCoding.makeDecoder().decode([GuideDTO].self, from: data)
        XCTAssertEqual(guides.count, 8)
        for guide in guides {
            let blocks = MarkdownBlock.parse(guide.body)
            XCTAssertGreaterThan(blocks.count, 3, guide.slug)
            XCTAssertTrue(blocks.contains { if case .heading = $0 { return true } else { return false } }, guide.slug)
            XCTAssertNotNil(GuideCategory(rawValue: guide.category), guide.slug)
        }
        let exercisesURL = url.deletingLastPathComponent().appendingPathComponent("exercises.json")
        let exercises = try JSONCoding.makeDecoder().decode([ExerciseDTO].self, from: Data(contentsOf: exercisesURL))
        XCTAssertEqual(exercises.count, 41)
        XCTAssertTrue(exercises.allSatisfy { MuscleGroup(rawValue: $0.muscleGroup) != nil })
    }
}
