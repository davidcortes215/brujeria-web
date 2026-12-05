# Web de BrujerIA

Sitio estático de [brujeria.pro](https://brujeria.pro), construido siguiendo el **BrujerIA Brand Book v3**.

## Estructura

```
├── index.html          Portada (manifiesto, propósito, servicios, proceso, Nevko, herramienta, principios, contacto)
├── gracias.html        Confirmación tras enviar el formulario de contacto
├── 404.html            Página de error autocontenida (GitHub Pages la sirve automáticamente)
├── aviso-legal.html    Aviso legal
├── privacidad.html     Política de privacidad
├── hoja/               Enlace corto brujeria.pro/hoja: redirige a descargas/mapa-de-un-proceso.pdf
├── nevko/              Demo de Nevko: copia de dist-demo de su proyecto, salvo nevko/index.html,
│                       que se mantiene aquí (al actualizar, copiar todo menos ese archivo)
├── descargas/          Imágenes y PDF de las publicaciones, y material descargable
├── css/styles.css      Estilos (Space Grotesk + Space Mono vía Google Fonts)
├── js/main.js          Mejora progresiva: revelado sutil, sección activa en la navegación y envío del formulario
├── assets/             Logotipo, trazo, favicon y og-image extraídos del brand book
└── CNAME               Dominio propio (brujeria.pro)
```

## Reglas de marca aplicadas

- **Tres colores, nada más**: Negro `#141414`, Blanco `#FEFEFE`, Vermellón `#E8380D` (siempre por debajo del 5 % de la pieza; señala, no decora).
- **Tipografía**: Space Grotesk (Light/Regular/Medium/Bold) como voz principal; Space Mono para cabeceras de sección, etiquetas y datos técnicos. Jerarquía por tamaño y peso, nunca por color ni subrayado.
- **Composición**: margen mínimo del 6 % en los cuatro lados (`--margen: 6vw`), texto alineado a la izquierda, sin justificar, una idea por sección, el vacío se respeta.
- **El trazo**: ángulo original de 32°, sin rotar ni deformar (se usa el asset extraído del brand book). Un solo trazo en toda la página: firma el cierre (sección de contacto), no decora. En `assets/` quedan las variantes negro/blanco a alta resolución como kit de marca.
- **Logotipo**: variantes positivo/negativo del brand book, altura mínima digital de 24 px respetada (32 px en el pie).

## Formulario de contacto

Cada envío sale a la vez por dos servicios independientes, cada uno hacia un buzón
distinto, para que la caída de uno no haga perder el mensaje:

1. [Web3Forms](https://web3forms.com): es el `action` del formulario, así que también
   funciona sin JavaScript (POST normal con redirección a `gracias.html`).
2. [FormSubmit](https://formsubmit.co): por JavaScript, como respaldo, a través de un
   alias aleatorio.

Con JavaScript, el visitante solo pasa a `gracias.html` si al menos uno de los dos
confirma la recepción; si fallan ambos, ve un error con una vía alternativa
(hola@brujeria.pro), nunca un falso «enviado». Incluye una casilla oculta antispam.

## Publicación

Sitio 100 % estático, sin build, publicado con GitHub Pages desde la rama `main`
con el dominio del archivo `CNAME`. Para verlo en local basta con abrir `index.html`
en el navegador o servir la carpeta con cualquier servidor estático.

Al cambiar `css/styles.css` o `js/main.js`, sube el número `?v=` con el que los
enlaza cada página para que los navegadores no usen la versión antigua.
