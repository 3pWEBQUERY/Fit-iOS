import Foundation

/// Block-Elemente der Guides. Bewusst klein gehalten: Überschriften, Listen,
/// Tabellen und Absätze. Hervorhebungen im Text stellt die View dar.
enum MarkdownBlock: Hashable, Sendable {
    case heading(String)
    case bullet(String)
    case numbered(Int, String)
    case table([[String]])
    case paragraph(String)

    static func parse(_ markdown: String) -> [MarkdownBlock] {
        var result: [MarkdownBlock] = []
        var tableRows: [[String]] = []
        var paragraph: [String] = []

        func flush() {
            if !paragraph.isEmpty {
                result.append(.paragraph(paragraph.joined(separator: " ")))
                paragraph = []
            }
            if !tableRows.isEmpty {
                result.append(.table(tableRows))
                tableRows = []
            }
        }

        for rawLine in markdown.components(separatedBy: .newlines) {
            let line = rawLine.trimmingCharacters(in: .whitespaces)
            if line.isEmpty {
                flush()
                continue
            }
            if line.hasPrefix("#") {
                flush()
                let title = String(line.drop(while: { $0 == "#" })).trimmingCharacters(in: .whitespaces)
                result.append(.heading(title))
                continue
            }
            if line.hasPrefix("- ") {
                flush()
                result.append(.bullet(String(line.dropFirst(2))))
                continue
            }
            if line.hasPrefix("|") {
                if !paragraph.isEmpty { flush() }
                let cells = line.split(separator: "|").map { String($0).trimmingCharacters(in: .whitespaces) }
                // Trennzeile der Tabelle (| --- | --- |) überspringen.
                let isSeparator = cells.allSatisfy { cell in
                    !cell.isEmpty && cell.allSatisfy { $0 == "-" || $0 == ":" }
                }
                if !isSeparator { tableRows.append(cells) }
                continue
            }
            if let numbered = numberedItem(line) {
                flush()
                result.append(.numbered(numbered.number, numbered.text))
                continue
            }
            if !tableRows.isEmpty { flush() }
            paragraph.append(line)
        }
        flush()
        return result
    }

    /// Erkennt `1. Text`.
    private static func numberedItem(_ line: String) -> (number: Int, text: String)? {
        guard let dot = line.firstIndex(of: "."), let number = Int(line[line.startIndex..<dot]) else { return nil }
        let rest = line[line.index(after: dot)...]
        guard rest.hasPrefix(" ") else { return nil }
        return (number, String(rest.dropFirst()))
    }
}
