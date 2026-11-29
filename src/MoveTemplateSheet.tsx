import type { TemplateFolder, WorkoutTemplate } from './domain/types'
import { Sheet } from './Sheet'

/** Lists the unfiled group and every folder; choosing one files the template there. */
export function MoveTemplateSheet({ template, folders, onChoose, onClose }: {
  template: WorkoutTemplate
  folders: TemplateFolder[]
  onChoose: (folderId: string | undefined) => void
  onClose: () => void
}) {
  const option = (label: string, folderId: string | undefined) => (
    <li key={folderId ?? 'unfiled'}>
      <button type="button" className="move-option" aria-current={template.folderId === folderId ? 'true' : undefined} onClick={() => onChoose(folderId)}>
        {label}
      </button>
    </li>
  )
  return (
    <Sheet title={`Move ${template.name}`} onClose={onClose}>
      <ul className="move-list" aria-label="Folders">
        {option('My templates', undefined)}
        {folders.map((folder) => option(folder.name, folder.id))}
      </ul>
    </Sheet>
  )
}
