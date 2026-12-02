"use client"

import { useEffect, useId, useRef, useState } from "react"

export type NeuOption = { value: string; label: string; description?: string }

type Props = {
  label: string
  color: string
  value: string
  options: NeuOption[]
  onChange: (value: string) => void
  disabled?: boolean
  /** Muestra bajo el selector la descripción de la opción elegida. */
  showDescription?: boolean
}

/**
 * Desplegable con el estilo de la paleta. Sustituye al <select> nativo, cuya lista
 * dibuja el sistema operativo y no se puede estilizar. Patrón ARIA "listbox":
 * flechas para moverse, Enter/Espacio para elegir, Escape para cerrar.
 */
export function NeuSelect({ label, color, value, options, onChange, disabled, showDescription }: Props) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const id = useId()
  const selected = options.find((o) => o.value === value) ?? options[0]

  // Cerrar al hacer clic fuera.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("pointerdown", onDown)
    return () => document.removeEventListener("pointerdown", onDown)
  }, [open])

  // Al abrir, el foco pasa a la lista y la opción activa es la elegida.
  useEffect(() => {
    if (open) listRef.current?.focus()
  }, [open])

  // Con el teclado, la opción activa siempre queda a la vista (la lista tiene scroll).
  useEffect(() => {
    if (open) document.getElementById(`${id}-opt-${active}`)?.scrollIntoView({ block: "nearest" })
  }, [open, active, id])

  function openList() {
    if (disabled) return
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    setOpen(true)
  }

  function choose(i: number) {
    onChange(options[i].value)
    setOpen(false)
    buttonRef.current?.focus()
  }

  function onButtonKey(e: React.KeyboardEvent) {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault()
      openList()
    }
  }

  function onListKey(e: React.KeyboardEvent) {
    const last = options.length - 1
    if (e.key === "ArrowDown") setActive((a) => (a >= last ? 0 : a + 1))
    else if (e.key === "ArrowUp") setActive((a) => (a <= 0 ? last : a - 1))
    else if (e.key === "Home") setActive(0)
    else if (e.key === "End") setActive(last)
    else if (e.key === "Enter" || e.key === " ") choose(active)
    else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false)
      if (e.key === "Escape") buttonRef.current?.focus()
      return
    } else return
    e.preventDefault()
  }

  return (
    <div className="neu-dd" ref={rootRef}>
      <span className="neu-dd-label" id={`${id}-label`} style={{ color }}>
        {label}
      </span>
      <div className="neu-dd-anchor">
        <button
          ref={buttonRef}
          type="button"
          className={`neu-dd-trigger${open ? " open" : ""}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-labelledby={`${id}-label ${id}-value`}
          aria-describedby={showDescription ? `${id}-desc` : undefined}
          disabled={disabled}
          onClick={() => (open ? setOpen(false) : openList())}
          onKeyDown={onButtonKey}
        >
          <span id={`${id}-value`} className="neu-dd-value">
            {selected.label}
          </span>
          <svg className="neu-dd-chevron" viewBox="0 0 16 16" aria-hidden>
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {open && (
          <ul
            ref={listRef}
            className="neu-dd-list"
            role="listbox"
            tabIndex={-1}
            aria-labelledby={`${id}-label`}
            aria-activedescendant={`${id}-opt-${active}`}
            onKeyDown={onListKey}
          >
            {options.map((o, i) => {
              const isSelected = o.value === value
              return (
                <li
                  key={o.value}
                  id={`${id}-opt-${i}`}
                  role="option"
                  aria-selected={isSelected}
                  className={`neu-dd-option${i === active ? " active" : ""}${isSelected ? " selected" : ""}`}
                  onPointerEnter={() => setActive(i)}
                  onClick={() => choose(i)}
                >
                  <span className="neu-dd-text">
                    <span className="neu-dd-option-label">{o.label}</span>
                    {o.description && <span className="neu-dd-desc">{o.description}</span>}
                  </span>
                  {isSelected && (
                    <svg className="neu-dd-check" viewBox="0 0 16 16" aria-hidden>
                      <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {showDescription && selected.description && (
        <p id={`${id}-desc`} className="neu-dd-help" aria-live="polite">
          {selected.description}
        </p>
      )}
    </div>
  )
}
