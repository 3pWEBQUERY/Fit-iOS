import PhotosUI
import SwiftUI
import UIKit

/// Menge, Mahlzeit, Notiz und Foto eines Eintrags erfassen oder bearbeiten.
struct EntryEditorView: View {
    @Environment(AppEnvironment.self) private var environment
    @Environment(\.dismiss) private var dismiss
    @State var model: EntryEditorViewModel
    var onSaved: (() -> Void)?

    @State private var pickerItem: PhotosPickerItem?
    @State private var showsCamera = false
    @State private var showsDeleteConfirmation = false
    @FocusState private var gramsFocused: Bool

    var body: some View {
        Form {
            Section {
                VStack(alignment: .leading, spacing: 4) {
                    Text(model.title).font(.headline)
                    if let brand = model.brand {
                        Text(brand).font(.subheadline).foregroundStyle(.secondary)
                    }
                }
                NumberField(title: "Menge", text: $model.gramsText, unit: "g")
                    .focused($gramsFocused)
                Picker("Mahlzeit", selection: $model.meal) {
                    ForEach(MealType.allCases) { meal in
                        Text(meal.title).tag(meal)
                    }
                }
                DatePicker(
                    "Datum",
                    selection: Binding(
                        get: { model.day.date() },
                        set: { model.day = Day($0) }
                    ),
                    in: ...Date(),
                    displayedComponents: .date
                )
            }

            Section("Nährwerte für diese Menge") {
                if let preview = model.preview {
                    LabeledContent("Energie", value: "\(Format.kcal(preview.kcal)) kcal")
                    LabeledContent("Protein", value: "\(Format.grams(preview.proteinG)) g")
                    LabeledContent("Kohlenhydrate", value: "\(Format.grams(preview.carbsG)) g")
                    LabeledContent("davon Zucker", value: "\(Format.grams(preview.sugarG)) g")
                    LabeledContent("Fett", value: "\(Format.grams(preview.fatG)) g")
                    LabeledContent("davon gesättigt", value: "\(Format.grams(preview.saturatedFatG)) g")
                    LabeledContent("Ballaststoffe", value: "\(Format.grams(preview.fiberG)) g")
                    LabeledContent("Salz", value: "\(Format.grams(preview.saltG)) g")
                } else {
                    Text("Gib eine Menge ein, um die Nährwerte zu sehen.")
                        .foregroundStyle(.secondary)
                }
            }

            Section("Foto") {
                photoPreview
                PhotosPicker(selection: $pickerItem, matching: .images) {
                    Label("Aus Fotos wählen", systemImage: "photo.on.rectangle")
                }
                if UIImagePickerController.isSourceTypeAvailable(.camera) {
                    Button {
                        showsCamera = true
                    } label: {
                        Label("Foto aufnehmen", systemImage: "camera")
                    }
                }
                if hasPhoto {
                    Button(role: .destructive) {
                        model.newPhoto = nil
                        model.removeExistingPhoto = true
                    } label: {
                        Label("Foto entfernen", systemImage: "trash")
                    }
                }
            }

            Section("Notiz") {
                TextField("Optional", text: $model.note, axis: .vertical)
                    .lineLimit(2...5)
            }

            if model.showsOFFAttribution {
                Section { OpenFoodFactsAttribution() }
            }

            if model.isEditing {
                Section {
                    Button("Eintrag löschen", role: .destructive) {
                        showsDeleteConfirmation = true
                    }
                }
            }
        }
        .navigationTitle(model.isEditing ? "Eintrag bearbeiten" : "Menge")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if model.isEditing {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen") { dismiss() }
                }
            }
            ToolbarItem(placement: .confirmationAction) {
                Button(model.isEditing ? "Sichern" : "Hinzufügen") {
                    if model.save(environment: environment) {
                        if let onSaved { onSaved() } else { dismiss() }
                    }
                }
                .disabled(model.grams == nil)
            }
        }
        .onAppear {
            if !model.isEditing { gramsFocused = true }
        }
        .onChange(of: pickerItem) { _, item in
            guard let item else { return }
            Task {
                if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) {
                    model.newPhoto = image
                    model.removeExistingPhoto = false
                }
                pickerItem = nil
            }
        }
        .fullScreenCover(isPresented: $showsCamera) {
            CameraPicker { image in
                model.newPhoto = image
                model.removeExistingPhoto = false
            }
            .ignoresSafeArea()
        }
        .alert(
            "Eingabe prüfen",
            isPresented: Binding(get: { model.errorMessage != nil }, set: { if !$0 { model.clearError() } })
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.errorMessage ?? "")
        }
        .confirmationDialog("Eintrag löschen?", isPresented: $showsDeleteConfirmation, titleVisibility: .visible) {
            Button("Löschen", role: .destructive) {
                model.delete(environment: environment)
                dismiss()
            }
            Button("Abbrechen", role: .cancel) {}
        } message: {
            Text("Der Eintrag wird auf allen deinen Geräten entfernt.")
        }
    }

    private var hasPhoto: Bool {
        model.newPhoto != nil || model.existingImageID != nil || model.existingPendingFile != nil
    }

    @ViewBuilder
    private var photoPreview: some View {
        if let photo = model.newPhoto {
            Image(uiImage: photo)
                .resizable()
                .scaledToFill()
                .frame(height: 180)
                .frame(maxWidth: .infinity)
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                .accessibilityLabel("Gewähltes Foto")
        } else if model.existingImageID != nil || model.existingPendingFile != nil {
            MediaImage(
                mediaID: model.existingImageID,
                pendingFile: model.existingPendingFile,
                accessibilityText: "Foto zu \(model.title)"
            )
            .frame(height: 180)
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
    }
}

/// Kamera über UIKit (SwiftUI bietet dafür keine eigene Ansicht).
struct CameraPicker: UIViewControllerRepresentable {
    let onImage: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let controller = UIImagePickerController()
        controller.sourceType = .camera
        controller.delegate = context.coordinator
        return controller
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        private let parent: CameraPicker

        init(_ parent: CameraPicker) {
            self.parent = parent
        }

        func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            if let image = info[.originalImage] as? UIImage {
                parent.onImage(image)
            }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            parent.dismiss()
        }
    }
}
