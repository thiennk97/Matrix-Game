import { getAudioContext } from '~/utils/common/audioContext'

// Punchy procedural FPS audio synthesizer for Tank V2 (Saltline-inspired)
class TankV2AudioEngine {
  public enabled = true

  private ctx(): AudioContext | null {
    if (!this.enabled) return null
    return getAudioContext()
  }

  private noiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec))
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const ch = buf.getChannelData(0)
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1
    }
    return buf
  }

  public cannonFire() {
    const ctx = this.ctx()
    if (!ctx) return
    const now = ctx.currentTime

    // Deep sub-bass punch
    const osc = ctx.createOscillator()
    const oscGain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(165, now)
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.16)
    oscGain.gain.setValueAtTime(0.42, now)
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
    osc.connect(oscGain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.19)

    // Sharp mechanical crack
    const noise = ctx.createBufferSource()
    noise.buffer = this.noiseBuffer(ctx, 0.14)
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(1400, now)
    bp.frequency.exponentialRampToValueAtTime(320, now + 0.12)
    bp.Q.value = 0.9
    const nGain = ctx.createGain()
    nGain.gain.setValueAtTime(0.32, now)
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14)
    noise.connect(bp).connect(nGain).connect(ctx.destination)
    noise.start(now)
    noise.stop(now + 0.14)
  }

  public rocketFire() {
    const ctx = this.ctx()
    if (!ctx) return
    const now = ctx.currentTime

    // Ignition thump
    const osc = ctx.createOscillator()
    const oGain = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(110, now)
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.28)
    oGain.gain.setValueAtTime(0.28, now)
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3)
    osc.connect(oGain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.31)

    // Thruster whoosh
    const noise = ctx.createBufferSource()
    noise.buffer = this.noiseBuffer(ctx, 0.42)
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(450, now)
    filter.frequency.exponentialRampToValueAtTime(1800, now + 0.18)
    filter.frequency.exponentialRampToValueAtTime(300, now + 0.4)
    const nGain = ctx.createGain()
    nGain.gain.setValueAtTime(0.02, now)
    nGain.gain.linearRampToValueAtTime(0.36, now + 0.05)
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42)
    noise.connect(filter).connect(nGain).connect(ctx.destination)
    noise.start(now)
    noise.stop(now + 0.42)
  }

  public hitMarker(isKill = false) {
    const ctx = this.ctx()
    if (!ctx) return
    const now = ctx.currentTime

    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(isKill ? 2100 : 1650, now)
    osc.frequency.exponentialRampToValueAtTime(isKill ? 980 : 750, now + 0.055)
    gain.gain.setValueAtTime(0.22, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06)
    osc.connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.065)

    if (isKill) {
      const osc2 = ctx.createOscillator()
      const g2 = ctx.createGain()
      osc2.type = 'triangle'
      osc2.frequency.setValueAtTime(1250, now + 0.05)
      osc2.frequency.exponentialRampToValueAtTime(1850, now + 0.16)
      g2.gain.setValueAtTime(0.2, now + 0.05)
      g2.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
      osc2.connect(g2).connect(ctx.destination)
      osc2.start(now + 0.05)
      osc2.stop(now + 0.19)
    }
  }

  public explosion(big = true) {
    const ctx = this.ctx()
    if (!ctx) return
    const now = ctx.currentTime
    const dur = big ? 0.55 : 0.24

    // Low boom
    const osc = ctx.createOscillator()
    const og = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(big ? 92 : 120, now)
    osc.frequency.exponentialRampToValueAtTime(22, now + dur)
    og.gain.setValueAtTime(big ? 0.5 : 0.28, now)
    og.gain.exponentialRampToValueAtTime(0.001, now + dur)
    osc.connect(og).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + dur + 0.02)

    // Rumble debris noise
    const noise = ctx.createBufferSource()
    noise.buffer = this.noiseBuffer(ctx, dur)
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(big ? 950 : 650, now)
    lp.frequency.exponentialRampToValueAtTime(110, now + dur)
    const ng = ctx.createGain()
    ng.gain.setValueAtTime(big ? 0.42 : 0.22, now)
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur)
    noise.connect(lp).connect(ng).connect(ctx.destination)
    noise.start(now)
    noise.stop(now + dur)
  }

  public impactSteel() {
    const ctx = this.ctx()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(2400, now)
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.09)
    g.gain.setValueAtTime(0.14, now)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09)
    osc.connect(g).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.1)
  }

  public hurt() {
    const ctx = this.ctx()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(140, now)
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.14)
    g.gain.setValueAtTime(0.28, now)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15)
    osc.connect(g).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.16)
  }

  public pickup() {
    const ctx = this.ctx()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(660, now)
    osc.frequency.setValueAtTime(990, now + 0.07)
    g.gain.setValueAtTime(0.16, now)
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2)
    osc.connect(g).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.22)
  }
}

export const tankV2Audio = new TankV2AudioEngine()
