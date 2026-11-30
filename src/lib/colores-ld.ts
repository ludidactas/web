// Paleta de marca LD (ver identidad visual). Estos son los únicos hex "crudos" permitidos: tailwind.config
// los expone como clases ld-*, y los componentes que pintan SVG por props (p. ej. `Boton`) los importan de acá.
export const ldVioletaClaro = '#8345FE'
export const ldVioletaOscuro = '#6F41CB'
export const ldAzulClaro = '#00B0D2'
export const ldAzulOscuro = '#4198AA'
export const ldAmarilloClaro = '#fcd55a'
export const ldAmarilloOscuro = '#f59927'
export const ldMagenta = '#94268f'
// emerald-500 / -700 / -200 de Tailwind
export const ldVerde = '#10b981'
export const ldVerdeOscuro = '#047857'
export const ldVerdeClaro = '#a7f3d0'

/** Color sólido equivalente a `hex` con opacidad `alfa` sobre blanco (p. ej. ld-violeta/20 para un fill de SVG). */
export function sobreBlanco(hex: string, alfa: number) {
  const canales = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return (
    '#' +
    canales
      .map((c) =>
        Math.round(c * alfa + 255 * (1 - alfa))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  )
}
