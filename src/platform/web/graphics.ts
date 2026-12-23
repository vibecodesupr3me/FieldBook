import type { GraphicsProbe } from '../types';

function canDrawTo(gl: WebGL2RenderingContext, format: number): boolean {
  const texture = gl.createTexture();
  const target = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, format, 4, 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const works = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.deleteFramebuffer(target);
  gl.deleteTexture(texture);
  return works;
}

/** Opens a small WebGL2 context and keeps it, so losing it can be noticed. */
export function probeGraphics(): GraphicsProbe {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2');
  if (!gl) {
    return {
      info: {
        webgl2: false,
        renderer: 'none',
        maxTextureSize: 0,
        maxDrawBuffers: 0,
        canDrawTo: { rgba16f: false, rgba32f: false, rg16f: false, r16f: false },
        floatFiltering: false,
        floatBlending: false,
      },
      timesLost: () => 0,
    };
  }

  // Browsers keep a page they have left in memory. Hand the graphics back.
  let left = false;
  window.addEventListener('pagehide', () => {
    left = true;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  });

  let lost = 0;
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault(); // lets the browser restore it, so a second loss is counted too
    if (!left) lost += 1;
  });

  // Asking for an extension also switches it on, so these come before the texture tests.
  gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('EXT_color_buffer_half_float');
  return {
    info: {
      webgl2: true,
      renderer: String(gl.getParameter(gl.RENDERER)),
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
      maxDrawBuffers: gl.getParameter(gl.MAX_DRAW_BUFFERS) as number,
      canDrawTo: {
        rgba16f: canDrawTo(gl, gl.RGBA16F),
        rgba32f: canDrawTo(gl, gl.RGBA32F),
        rg16f: canDrawTo(gl, gl.RG16F),
        r16f: canDrawTo(gl, gl.R16F),
      },
      floatFiltering: gl.getExtension('OES_texture_float_linear') !== null,
      floatBlending: gl.getExtension('EXT_float_blend') !== null,
    },
    timesLost: () => lost,
  };
}
