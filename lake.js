'use strict';

const scene = document.querySelector('#scene');
const water = scene.appendChild(document.createElement('canvas'));
const effects = scene.appendChild(document.createElement('canvas'));
const painter = effects.getContext('2d');
const gl = water.getContext('webgl', { alpha: false, antialias: false });
const objects = [
  { name: '小石頭', image: 'small.webp', size: .062, strength: .56, wavelength: .35, speed: 1.18, spray: 8 },
  { name: '小片石', image: 'flat.webp', size: .093, strength: .51, wavelength: .40, speed: 1.20, spray: 9, skims: true },
  { name: '中石頭', image: 'medium.webp', size: .154, strength: 1.26, wavelength: .66, speed: 1.42, spray: 30 },
  { name: '許願金幣', image: 'coin.png', size: .073, strength: .36, wavelength: .28, speed: 1.12, spray: 6, coin: true },
];
for (const object of objects) {
  object.sprite = new Image();
  object.sprite.src = object.image;
}
const limit = 32;
const shoreline = .35;
const horizon = .25;
const height = 1.42;
const focal = .91;
const gravity = 9.81;
const releaseHeight = .34;
const skimmingReleaseHeight = .075;
const nearDepth = .85;
const lifetime = 8;
let selected = 0;
let width = 1, viewHeight = 1, scale = 1, aspect = 1;
let photoReady = false, program, uniforms, texture;
let impacts = [], flights = [], droplets = [];
let gesture = null;

const fragment = `
precision highp float;
varying vec2 uv;
uniform sampler2D photo;
uniform vec2 crop;
uniform vec2 view;
uniform float now;
uniform float shore;
uniform float horizon;
uniform int hitCount;
uniform vec4 hits[${limit}];
uniform vec2 waves[${limit}];

void main() {
  vec2 base = (uv - vec2(.5, shore)) * crop + vec2(.5, .35);
  vec3 original = texture2D(photo, base).rgb;
  if (uv.y <= shore) {
    gl_FragColor = vec4(original, 1.);
    return;
  }
  float z = 1.42 * .91 / (uv.y - horizon);
  vec2 p = vec2((uv.x - .5) * view.x * z / .91, z);
  float breeze = sin(p.x * 7. - p.y * 3.1 + now * 1.3)
      + .55 * sin(p.x * 11. + p.y * 9. - now * 1.7);
  vec2 slope = vec2(breeze * .0009, breeze * .0014);
  vec2 impulse = vec2(0.);
  for (int i = 0; i < ${limit}; i++) {
    if (i >= hitCount) break;
    vec4 hit = hits[i];
    float age = now - hit.z;
    if (hit.w > 0. && age >= 0. && age < 8.) {
      vec2 offset = p - hit.xy;
      float r = length(offset);
      float behind = age * waves[i].y - r;
      float band = smoothstep(-.12, .22, behind) * (1. - smoothstep(.4, 2.1, behind));
      float attenuation = band * hit.w * exp(-age * .38) / sqrt(1. + r * 2.2);
      float phase = behind * 6.283185 / waves[i].x;
      impulse += offset / max(r, .08) * cos(phase) * attenuation * .074;
    }
  }
  slope += impulse;
  float edge = smoothstep(shore, shore + .035, uv.y);
  vec2 skew = vec2(slope.x * .57 / view.x, slope.y * .67);
  vec2 reflected = base + skew * edge * crop;
  reflected.y = max(reflected.y, .35);
  vec3 color = texture2D(photo, reflected).rgb;
  color += edge * vec3(.45, .58, .57) * (impulse.y + .24 * impulse.x);
  gl_FragColor = vec4(max(vec3(0.), color), 1.);
}
`;

function shader(type, source) {
  const compiled = gl.createShader(type);
  gl.shaderSource(compiled, source);
  gl.compileShader(compiled);
  if (!gl.getShaderParameter(compiled, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(compiled));
  }
  return compiled;
}

function setUpWater(image) {
  program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, `
    attribute vec2 position;
    varying vec2 uv;
    void main() {
      uv = position * vec2(.5, -.5) + .5;
      gl_Position = vec4(position, 0., 1.);
    }
  `));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  gl.useProgram(program);
  const mesh = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'position');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  for (const parameter of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
    gl.texParameteri(gl.TEXTURE_2D, parameter, gl.CLAMP_TO_EDGE);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  uniforms = Object.fromEntries(['crop','view','now','shore','horizon','hitCount','hits[0]','waves[0]'].map(
    name => [name, gl.getUniformLocation(program, name)]
  ));
  gl.uniform1f(uniforms.shore, shoreline);
  gl.uniform1f(uniforms.horizon, horizon);
}

const photo = new Image();
photo.onload = () => {
  photoReady = true;
  if (gl) {
    try {
      setUpWater(photo);
    } catch (error) {
      console.warn('WebGL initialization failed', error);
      uniforms = null;
      water.hidden = true;
    }
  }
};
photo.src = 'lake.jpg';
if (!gl) water.hidden = true;
water.addEventListener('webglcontextlost', event => {
  event.preventDefault();
  uniforms = null;
  water.hidden = true;
});
water.addEventListener('webglcontextrestored', () => {
  if (photoReady) {
    setUpWater(photo);
    water.hidden = false;
  }
});

function resize() {
  width = scene.clientWidth;
  viewHeight = scene.clientHeight;
  aspect = width / viewHeight;
  scale = Math.min(devicePixelRatio, 1.5, 1600 / width, 1100 / viewHeight);
  for (const canvas of [water, effects]) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(viewHeight * scale);
  }
  painter.setTransform(scale, 0, 0, scale, 0, 0);
}
new ResizeObserver(resize).observe(scene);
resize();

function project(x, z, elevation = 0) {
  const zoom = focal * viewHeight / z;
  return { x: width / 2 + x * zoom, y: horizon * viewHeight + (height - elevation) * zoom, zoom };
}

function onWater(x, y) {
  return x >= 0 && x < width && y >= shoreline * viewHeight + 2 && y < viewHeight;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function timeToWater(elevation, up) {
  return (up + Math.sqrt(up * up + 2 * gravity * elevation)) / gravity;
}

function flightPosition(flight, elapsed) {
  return {
    x: flight.x + flight.vx * elapsed,
    z: Math.max(nearDepth, flight.z + flight.vz * elapsed),
    elevation: Math.max(0, flight.elevation + flight.up * elapsed - .5 * gravity * elapsed ** 2),
  };
}

const wishDayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' });
const wishKey = 'lake-ripples:last-wish-day';
let usedWishDay = '';
try { usedWishDay = localStorage.getItem(wishKey) || ''; } catch {}
const wishEffects = [];

function wishAvailable() {
  let savedDay;
  try { savedDay = localStorage.getItem(wishKey); } catch {}
  const today = wishDayFormat.format(new Date());
  return usedWishDay !== today && savedDay !== today;
}

function launchCoin(object, release, vx, vy, start) {
  if (!wishAvailable()) { refreshWish(); return; }
  usedWishDay = wishDayFormat.format(new Date());
  try { localStorage.setItem(wishKey, usedWishDay); } catch {}
  const y = clamp(release.y, shoreline * viewHeight + 5, viewHeight * .9);
  const launch = { x: clamp(release.x, 0, width), y };
  const zoom = pointerZoom(y, object);
  const z = focal * viewHeight / zoom;
  const x = (launch.x - width / 2) / zoom;
  const elevation = height - (y - horizon * viewHeight) / zoom;
  const duration = .96;
  const up = (.5 * gravity * duration ** 2 - elevation) / duration;
  const targetX = clamp(launch.x + vx * .22, width * .1, width * .9);
  const targetY = clamp(y + vy * .14 - viewHeight * .03, viewHeight * .43, viewHeight * .88);
  const targetZoom = (targetY - horizon * viewHeight) / height;
  const targetZ = focal * viewHeight / targetZoom;
  flights.push({
    object, x, z, elevation, up, start, duration,
    vx: ((targetX - width / 2) / targetZoom - x) / duration,
    vz: (targetZ - z) / duration,
    wishGranted: Math.random() < .20,
  });
  choose(0);
  refreshWish();
  wishStatus.textContent = '許願金幣已擲出';
}

function throwStone(object, release, velocityX, velocityY) {
  const speed = Math.hypot(velocityX, velocityY);
  const start = performance.now() / 1000;
  if (object.coin) {
    launchCoin(object, release, velocityX, velocityY, start);
    return;
  }
  if (speed < 55) {
    if (!onWater(release.x, release.y)) return;
    const zoom = (release.y - horizon * viewHeight) / height;
    impact(object, (release.x - width / 2) / zoom, focal * viewHeight / zoom, start, .55);
    return;
  }

  // Unproject the release position so the stone starts under the pointer.
  const zoom = pointerZoom(release.y, object);
  const z = focal * viewHeight / zoom;
  const x = (release.x - width / 2) / zoom;
  const elevation = height - (release.y - horizon * viewHeight) / zoom;
  const flick = Math.min(speed, 1700) / speed;
  const lift = object.skims ? .20 + speed * flick * .00016 : 1.15 + speed * flick * .0012;
  const upwardResponse = object.skims ? .46 : .8;
  const up = clamp(lift - velocityY * flick / zoom * upwardResponse, -3, 4.4);
  const depthResponse = object.skims ? 1.06 : .58;
  const vz = clamp(-velocityY * flick / zoom * depthResponse, -2, object.skims ? 4.4 : 3.4);
  const lateralResponse = object.skims ? 1.18 : .62;
  const vx = velocityX * flick / zoom * lateralResponse + x * vz / z;
  const horizontalLimit = object.skims ? 5.9 : 2.55;
  const duration = timeToWater(elevation, up);
  flights.push({
    x, z, elevation, vx: clamp(vx, -horizontalLimit, horizontalLimit), vz, up, start, duration, object,
  });
  if (flights.length > 20) flights.shift();
}

function recordPointer(event) {
  const samples = event.getCoalescedEvents?.();
  for (const sample of samples?.length ? samples : [event]) {
    gesture.path.push({ x: sample.clientX, y: sample.clientY, time: sample.timeStamp });
  }
  const latest = gesture.path.at(-1);
  while (gesture.path.length > 2 && gesture.path[1].time <= latest.time - 95) {
    gesture.path.shift();
  }
}

function finishGesture(event) {
  if (gesture?.id !== event.pointerId) return;
  recordPointer(event);
  const { path, object } = gesture;
  const release = path.at(-1);
  const recent = path.find(point => point.time >= release.time - 115);
  const elapsed = recent ? Math.max(16, release.time - recent.time) / 1000 : 1;
  const dx = recent ? release.x - recent.x : 0;
  const dy = recent ? release.y - recent.y : 0;
  cancelGesture();
  if (onWater(release.x, release.y) || Math.hypot(dx, dy) > 4) {
    throwStone(object, release, dx / elapsed, dy / elapsed);
  }
}

function cancelGesture() {
  if (!gesture) return;
  const { id } = gesture;
  gesture = null;
  scene.classList.remove('is-aiming');
  if (scene.hasPointerCapture(id)) scene.releasePointerCapture(id);
}

function impact(stone, x, z, time, energy, skim = null) {
  lakeAudio.splash(x, z, stone.strength, energy, Boolean(skim));
  const object = { ...stone, strength: stone.strength * energy };
  impacts.push({ x, z, object, time, energy, skim });
  if (impacts.length > limit) impacts.shift();
  const spray = skim ? Math.max(2, Math.ceil(object.spray * energy * .8)) : Math.ceil(object.spray * energy);
  for (let i = 0; i < spray; i++) {
    const angle = Math.random() * Math.PI * 2;
    const velocity = (.18 + Math.random() * .85) * object.strength;
    const drift = skim ? .13 + Math.random() * .24 : 0;
    droplets.push({
      x, z, time,
      vx: Math.cos(angle) * velocity + (skim?.vx ?? 0) * drift,
      vz: Math.sin(angle) * velocity + (skim?.vz ?? 0) * drift,
      up: (.65 + Math.random() * 2.25) * Math.sqrt(object.strength) * (skim ? .7 : 1),
      size: .006 + Math.random() * .012,
    });
  }
  if (droplets.length > 480) droplets.splice(0, droplets.length - 480);
}

function rock(point, object, rotation) {
  const { sprite } = object;
  if (!sprite.naturalWidth) return;
  const radius = Math.max(1.1, point.zoom * object.size);
  const halfHeight = radius * sprite.naturalHeight / sprite.naturalWidth;
  painter.save();
  painter.translate(point.x, point.y);
  painter.rotate(rotation);
  painter.drawImage(sprite, -radius, -halfHeight, radius * 2, halfHeight * 2);
  painter.restore();
}

function smoothRamp(value) {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
}

function skippingRebound(flight, down) {
  if (!flight.object.skims) return null;
  const surfaceSpeed = Math.hypot(flight.vx, flight.vz);
  const incidence = Math.atan2(down, surfaceSpeed) * 180 / Math.PI;
  const firstContact = flight.skimStability === undefined;
  // A fast, shallow first contact keeps the flat stone stable through later skips.
  const skimStability = flight.skimStability
    ?? smoothRamp((surfaceSpeed - 2.7) / 3.1) * smoothRamp((27 - incidence) / 14.5);
  const minimumSpeed = firstContact ? 1.78 : 1.62 - 1.05 * skimStability;
  const maximumIncidence = 27 + 9 * clamp((surfaceSpeed - 1.78) / 4.12, 0, 1);
  if (surfaceSpeed < minimumSpeed || incidence > maximumIncidence) return null;

  const retention = firstContact ? .70 + .025 * skimStability : .73 + .18 * skimStability;
  const lift = firstContact ? .56 - .12 * skimStability : .63 + .303 * skimStability;
  const up = down * lift;
  if (up < .29 - .193 * skimStability) return null;
  return { vx: flight.vx * retention, vz: flight.vz * retention, up, skimStability };
}

function advanceFlight(flight, time) {
  while (time >= flight.start + flight.duration) {
    const contact = flight.start + flight.duration;
    const { x, z } = flightPosition(flight, flight.duration);
    const down = gravity * flight.duration - flight.up;
    // Match the crossing velocity to the near-plane constraint used by flightPosition.
    if (flight.vz < 0 && z === nearDepth) flight.vz = 0;
    if (flight.object.coin) {
      impact(flight.object, x, z, contact, .66);
      wishEffects.push(createWishParticles(x, z, contact, flight.wishGranted));
      wishStatus.textContent = flight.wishGranted ? '金色光點從湖面升起' : '金色光點在湖面散去，許願未成功';
      return false;
    }
    const rebound = skippingRebound(flight, down);
    impact(flight.object, x, z, contact, clamp(down / 3.5, .07, 1.5), rebound);
    if (!rebound) return false;
    Object.assign(flight, rebound, {
      x, z, elevation: 0, start: contact, duration: timeToWater(0, rebound.up),
    });
  }
  return true;
}

const hitData = new Float32Array(limit * 4);
const waveData = new Float32Array(limit * 2);
function renderWater(time) {
  const ratio = photo.naturalWidth / photo.naturalHeight;
  const cropX = Math.min(1, aspect / ratio);
  const cropY = Math.min(1, ratio / aspect);
  if (!uniforms) {
    if (photoReady) {
      const sourceWidth = photo.naturalWidth * cropX;
      const sourceHeight = photo.naturalHeight * cropY;
      painter.drawImage(photo, (photo.naturalWidth - sourceWidth) / 2,
        (photo.naturalHeight - sourceHeight) * shoreline, sourceWidth, sourceHeight, 0, 0, width, viewHeight);
    }
    for (const hit of impacts) {
      const age = time - hit.time;
      for (let crest = 0; crest < 4; crest++) {
        const radius = age * hit.object.speed - crest * hit.object.wavelength;
        if (radius <= 0) continue;
        painter.beginPath();
        for (let i = 0; i <= 64; i++) {
          const angle = i * Math.PI / 32;
          const point = project(hit.x + Math.cos(angle) * radius, Math.max(1, hit.z + Math.sin(angle) * radius));
          if (i === 0) painter.moveTo(point.x, point.y);
          else painter.lineTo(point.x, point.y);
        }
        const opacity = Math.min(.72, .65 * hit.object.strength * Math.exp(-age * .56));
        painter.strokeStyle = 'rgba(218,238,228,' + opacity + ')';
        painter.lineWidth = Math.max(1, viewHeight * .0018);
        painter.stroke();
      }
    }
    return;
  }

  hitData.fill(0);
  impacts.forEach((hit, i) => {
    hitData.set([hit.x, hit.z, hit.time, hit.object.strength], i * 4);
    waveData.set([hit.object.wavelength, hit.object.speed], i * 2);
  });
  gl.viewport(0, 0, water.width, water.height);
  gl.uniform2f(uniforms.crop, cropX, cropY);
  gl.uniform2f(uniforms.view, aspect, 1);
  gl.uniform1f(uniforms.now, time);
  gl.uniform1i(uniforms.hitCount, impacts.length);
  gl.uniform4fv(uniforms['hits[0]'], hitData);
  gl.uniform2fv(uniforms['waves[0]'], waveData);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

function renderSkimContacts(time) {
  for (const hit of impacts) {
    const age = time - hit.time;
    if (!hit.skim || age < 0 || age > .62) continue;
    const drift = .06 * age;
    const center = project(hit.x + hit.skim.vx * drift, hit.z + hit.skim.vz * drift);
    const ahead = project(hit.x + hit.skim.vx * (drift + .04), hit.z + hit.skim.vz * (drift + .04));
    const angle = Math.atan2(ahead.y - center.y, ahead.x - center.x);
    const size = clamp(center.zoom * (.013 + .055 * hit.energy), 1.2, 10);
    const fade = (1 - age / .62) ** 1.7;
    const opacity = fade * (.21 + .47 * Math.sqrt(hit.energy));
    painter.fillStyle = 'rgba(219,241,234,' + opacity + ')';
    painter.beginPath();
    painter.ellipse(center.x, center.y, size * (1 + age), Math.max(.55, size * .18), angle, 0, Math.PI * 2);
    painter.fill();
  }
}

function drawCoinFlight(flight, elapsed, point) {
  const radius = clamp(point.zoom * flight.object.size, 10, 32);
  const flip = .12 + .88 * Math.abs(Math.cos(elapsed * 18));
  painter.save();
  for (let i = 7; i >= 1; i--) {
    const sample = flightPosition(flight, Math.max(0, elapsed - i * .023));
    const ash = project(sample.x, sample.z, sample.elevation);
    painter.globalAlpha = .23 * (1 - i / 8);
    painter.fillStyle = '#ffd276';
    painter.beginPath();
    painter.arc(ash.x, ash.y, Math.max(1, radius * .14 * (1 - i / 10)), 0, Math.PI * 2);
    painter.fill();
  }
  painter.globalAlpha = 1;
  painter.translate(point.x, point.y);
  painter.rotate(elapsed * 3 - .25);
  painter.scale(flip, 1);
  painter.shadowColor = '#ffc96f';
  painter.shadowBlur = 16;
  if (flight.object.sprite.naturalWidth) {
    painter.drawImage(flight.object.sprite, -radius, -radius, radius * 2, radius * 2);
  }
  painter.restore();
}

function createWishParticles(x, z, start, rises) {
  const count = rises ? 54 : 27;
  const particles = Array.from({ length: count }, (_, i) => {
    const angle = i * 2.39996 + Math.random() * .5;
    return {
      angle,
      outward: .22 + Math.random() * .78,
      lift: .35 + Math.random() * .65,
      delay: Math.random() * (rises ? .52 : .13),
      lifetime: rises ? 1.9 + Math.random() * 1.35 : .8 + Math.random() * .48,
      size: .65 + Math.random() * 1.25,
      flicker: Math.random() * Math.PI * 2,
    };
  });
  return { x, z, start, rises, particles };
}

function drawWishParticles(effect, time) {
  const age = time - effect.start;
  let active = false;
  painter.save();
  painter.globalCompositeOperation = 'screen';
  for (const particle of effect.particles) {
    const elapsed = age - particle.delay;
    if (elapsed >= particle.lifetime) continue;
    active = true;
    if (elapsed < 0) continue;

    const progress = elapsed / particle.lifetime;
    const spread = effect.rises
      ? (.10 + .35 * progress) * particle.outward * progress ** .7
      : .65 * particle.outward * (1 - (1 - progress) ** 2);
    const angle = particle.angle + (effect.rises ? elapsed * .46 : 0);
    const elevation = effect.rises
      ? elapsed * (.65 + particle.lift * 1.22) + .21 * elapsed ** 2
      : .39 * particle.lift * Math.sin(Math.PI * progress ** .67);
    const point = project(
      effect.x + Math.cos(angle) * spread,
      effect.z + Math.sin(angle) * spread,
      elevation,
    );
    const shimmer = .75 + .25 * Math.sin(particle.flicker + elapsed * 15);
    const fade = Math.min(1, elapsed / .055) * (1 - smoothRamp((progress - .26) / .74));
    const radius = clamp(point.zoom / 218, .55, 1.23)
      * particle.size * (1 - .31 * progress);

    painter.globalAlpha = fade * shimmer;
    painter.fillStyle = particle.size > 1.45 ? '#ffe69a' : '#ffbf58';
    painter.beginPath();
    painter.arc(point.x, point.y, radius, 0, Math.PI * 2);
    painter.fill();
  }
  painter.restore();
  return active;
}

function frame(milliseconds) {
  const time = milliseconds / 1000;
  painter.clearRect(0, 0, width, viewHeight);

  flights = flights.filter(flight => advanceFlight(flight, time));
  impacts = impacts.filter(hit => time - hit.time < lifetime);
  renderWater(time);
  renderSkimContacts(time);
  for (let i = wishEffects.length - 1; i >= 0; i--) {
    if (!drawWishParticles(wishEffects[i], time)) wishEffects.splice(i, 1);
  }

  for (const flight of flights) {
    const elapsed = Math.max(0, time - flight.start);
    const { x, z, elevation } = flightPosition(flight, elapsed);
    if (flight.object.coin) { drawCoinFlight(flight, elapsed, project(x, z, elevation)); continue; }
    const fallSpeed = gravity * elapsed - flight.up;
    const direction = Math.sign(flight.vx) || 1;
    const rotation = flight.object.skims
      ? direction * clamp(Math.atan2(fallSpeed, Math.hypot(flight.vx, flight.vz)) * .28 - .12, -.32, .32)
      : elapsed * 9;
    rock(project(x, z, elevation), flight.object, rotation);
  }

  droplets = droplets.filter(drop => {
    const t = time - drop.time;
    const elevation = t * (drop.up - .5 * gravity * t);
    if (elevation < 0) return false;
    const point = project(drop.x + drop.vx * t, drop.z + drop.vz * t, elevation);
    const radius = Math.max(.55, drop.size * point.zoom);
    painter.fillStyle = 'rgba(232,249,244,.78)';
    painter.beginPath();
    painter.ellipse(point.x, point.y, radius, radius * 1.6, -.2, 0, Math.PI * 2);
    painter.fill();
    return true;
  });
  if (gesture) {
    const point = gesture.path.at(-1);
    rock({ ...point, zoom: pointerZoom(point.y, gesture.object) }, gesture.object, gesture.object.skims ? -.12 : 0);
  }
  requestAnimationFrame(frame);
}

function pointerZoom(y, object) {
  const aboveWater = object.skims ? skimmingReleaseHeight : releaseHeight;
  return Math.max(viewHeight * .15, (y - horizon * viewHeight) / (height - aboveWater));
}
requestAnimationFrame(frame);

scene.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || gesture || !onWater(event.clientX, event.clientY)) return;
  gesture = { id: event.pointerId, object: objects[selected], path: [] };
  recordPointer(event);
  scene.setPointerCapture(event.pointerId);
  scene.classList.add('is-aiming');
});

scene.addEventListener('pointermove', event => {
  if (gesture?.id === event.pointerId) recordPointer(event);
});

scene.addEventListener('pointerup', finishGesture);
for (const type of ['pointercancel', 'lostpointercapture']) {
  scene.addEventListener(type, event => {
    if (gesture?.id === event.pointerId) cancelGesture();
  });
}
scene.addEventListener('keydown', event => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    if (!event.repeat) {
      throwStone(objects[selected], { x: width * .5, y: viewHeight * .65 }, 30, -310);
    }
  }
});
const picker = document.querySelector('#picker');
const panel = document.querySelector('#objects');
const toggle = document.querySelector('#picker-toggle');
const buttons = [...panel.querySelectorAll('[data-object]')];
const coinChoice = buttons[3];
const coinCount = document.querySelector('#coin-count');
const wishStatus = document.querySelector('#wish-status');

function refreshWish() {
  const available = wishAvailable();
  coinChoice.disabled = !available;
  coinCount.textContent = available ? '今日 1 枚' : '今日已用';
  if (!available && selected === 3) choose(0);
}
refreshWish();
window.addEventListener('storage', event => {
  if (event.key === wishKey || event.key === null) refreshWish();
});

function showPicker(open) {
  if (open) refreshWish();
  panel.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  if (open) buttons[selected].focus();
}

function choose(index) {
  if (objects[index].coin && !wishAvailable()) return;
  selected = index;
  buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  toggle.querySelector('img').src = objects[index].image;
  toggle.setAttribute('aria-label', '選擇投擲物，目前為' + objects[index].name);
}

toggle.addEventListener('click', () => showPicker(panel.hidden));
buttons.forEach((button, index) => button.addEventListener('click', () => {
  choose(index);
  showPicker(false);
  toggle.focus();
}));
document.addEventListener('pointerdown', event => {
  if (!panel.hidden && !picker.contains(event.target)) showPicker(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !panel.hidden) {
    showPicker(false);
    toggle.focus();
  }
  if (['1', '2', '3', '4'].includes(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
    choose(Number(event.key) - 1);
  }
});
