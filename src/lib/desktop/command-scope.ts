import { floatingOwner } from "./floating-layers"
export type DesktopCommandScope="none"|"markdown"|"composer"|"input"|"preview"|"worldline"|"worldline-search"
/** Monaco's find widgets and our comment ViewZones contain ordinary controls.
 * Only its real text surfaces own manuscript commands. */
export function commandScope(target:HTMLElement|null):DesktopCommandScope{
 if(target?.closest('.chat-composer-editable'))return "composer"
 // docs/580 §7.5 (N2): a dialog, even one inside the worldline panel, keeps the ordinary rules below.
 const inDialog=!!target?.closest('[role="dialog"],[role="alertdialog"]')
 const worldline=!inDialog&&!!target?.closest('[data-command-scope="worldline"]')
 if(worldline&&target?.closest('[data-worldline-search]'))return "worldline-search"
 // docs/630 §4.9: the editable live preview text is the Markdown surface. Two steps, no combined selector (the review
 // fixtures answer any selector containing .desktop-markdown-editor). Its widgets (tables, card, comments) are not:
 // their inputs and editable cells stay inputs, everything else in them is preview text. Read-only → preview below.
 const live=target?.closest?.('.cm-content[contenteditable="true"]')
 if(live&&live.closest('.desktop-markdown-editor')){
  const widget=target!.closest('[data-live-widget]')
  if(!widget||!live.contains(widget))return "markdown"
  const field=target!.closest('input,textarea,[contenteditable="true"]')
  return field&&field!==live&&widget.contains(field)?"input":"preview"
 }
 const control=target?.closest('input,textarea,[contenteditable="true"]')
 if(control&&!control.matches('.inputarea,.native-edit-context,.ime-text-area'))return "input"
 if(target?.closest('.monaco-editor'))return "markdown"
 // docs/641: a floating layer of the editor (the selection toolbar) keeps the editor's preview scope.
 if(target?.closest('.desktop-markdown-editor')??floatingOwner(target))return "preview"
 // Last: the worldline canvas, tree and cards. After markdown/preview so the event editor's Monaco keeps md.find.
 if(worldline)return "worldline"
 return "none"
}
