<script setup>
import { ref, watch, onMounted, computed } from 'vue'
import QRCode from 'qrcode'
import blackbirdLogo from "@/assets/blackbirdIcon.png"

const props = defineProps({
    text: { type: String, required: true },
    // smallest width; a denser code is drawn larger, up to maxSize, and never wider than its container
    size: { type: Number, default: 200 },
    maxSize: { type: Number, default: 320 },
    margin: { type: Number, default: 2 },
    color: { type: Object, default: () => ({ dark: '#000000', light: '#ffffff' }) },
    logoSize: { type: Number, default: 40 },
    logoBackground: { type: Boolean, default: true },
    errorCorrectionLevel: { type: String, default: 'H' },
})

// a phone camera reads a code off a screen reliably from about 3 CSS pixels per module
const MODULE_PX = 3

const dataUrl = ref('')
const modules = ref(0)

async function generate() {
    try {
        modules.value = QRCode.create(props.text, { errorCorrectionLevel: props.errorCorrectionLevel }).modules.size
        // SVG stays sharp at whatever size the page gives it
        const svg = await QRCode.toString(props.text, {
            type: 'svg',
            margin: props.margin,
            color: props.color,
            errorCorrectionLevel: props.errorCorrectionLevel,
        })
        dataUrl.value = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    } catch {
        // more than a QR code holds: the page shows the link and code without it
        dataUrl.value = ''
        modules.value = 0
    }
}

onMounted(generate)
watch(
    () => [props.text, props.size, props.color.dark, props.color.light, props.errorCorrectionLevel],
    generate
)

const width = computed(() =>
    Math.min(props.maxSize, Math.max(props.size, (modules.value + 2 * props.margin) * MODULE_PX)))

const logoStyle = computed(() => ({
    width: `${props.logoSize}px`,
    height: `${props.logoSize}px`,
}))
</script>

<template>
    <div v-if="dataUrl" class="qr-wrapper" :style="{ width: `${width}px` }">
        <img :src="dataUrl" alt="QR code" />
        <div class="qr-logo" :class="{ padded: logoBackground }">
            <img :src="blackbirdLogo" :style="logoStyle" alt="Logo" />
        </div>
    </div>
</template>

<style scoped>
.qr-wrapper {
    position: relative;
    display: inline-block;
    max-width: 100%;
    aspect-ratio: 1;
}
.qr-wrapper > img {
    display: block;
    width: 100%;
    height: 100%;
}
.qr-logo {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 15px;
}
.qr-logo.padded {
    background: black;
    padding: 6px;
    box-shadow: 0 0 0 2px #ffffff;
}
.qr-logo img {
    display: block;
    object-fit: contain;
    border-radius: 5px;
    background-color: black;
}
</style>
