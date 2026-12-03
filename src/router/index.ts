import { createRouter, createWebHistory } from 'vue-router'
import DashboardLayout from '../layouts/DashboardLayout.vue'
import HomeView from '../views/HomeView.vue'
import { localPkiTools } from '../lib/local-pki-tools'
import { getToolByPath } from '../lib/tools-data'
import { recordRecentTool } from '../composables/useSearchDialog'
import i18n from '../plugins/i18n'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      component: DashboardLayout,
      children: [
        { path: '/tools/ssl-certificate', name: 'ssl-certificate', component: () => import('../views/tools/SslCertificate/index.vue') },
        { path: '/tools/stroke-worksheet', name: 'stroke-worksheet', component: () => import('../views/tools/StrokeWorksheet/index.vue') },
        { path: '/tools/pdf-verify', name: 'pdf-verify', component: () => import('../views/tools/PdfVerify/index.vue') },
        { path: '/tools/pdf-seal', name: 'pdf-seal', redirect: '/tools/pdf-verify' },
        { path: '/tools/offline-revocation', name: 'offline-revocation', component: () => import('../views/tools/OfflineRevocation/index.vue') },
        { path: '/tools/crl-verify', name: 'crl-verify', component: () => import('../views/tools/OfflineRevocation/index.vue'), props: { signatureOnly: true } },
        ...['ofd-seal', 'signature-debugger', 'seal-generator'].map(path => ({ path: `/tools/${path}`, redirect: '/' })),
        { path: '/tools/pki-workbench', name: 'pki-workbench', redirect: '/tools/csr-create' },
        ...localPkiTools.map(tool => ({ path: `/tools/${tool.mode}`, name: tool.mode, component: () => import('../views/tools/PkiTools/index.vue'), props: { mode: tool.mode } })),
        { path: '/tools/file-digest', name: 'file-digest', component: () => import('../views/tools/FileDigest/index.vue') },
        { path: '/tools/oid-explorer', name: 'oid-explorer', component: () => import('../views/tools/OidExplorer/index.vue') },
        {
          path: '',
          name: 'home',
          component: HomeView,
        },
        {
          path: '/tools',
          redirect: '/',
        },
        {
          path: '/tools/uuid-generator',
          name: 'uuid-generator',
          component: () => import('../views/tools/UuidGenerator/index.vue'),
        },
        {
          path: '/tools/qrcode-generator',
          name: 'qrcode-generator',
          component: () => import('../views/tools/QrcodeGeneratorView.vue'),
        },
        {
          path: '/tools/password-generator',
          name: 'password-generator',
          component: () => import('../views/tools/PasswordGeneratorView.vue'),
        },
        {
          path: '/tools/nanoid-generator',
          name: 'nanoid-generator',
          component: () => import('../views/tools/NanoidGeneratorView.vue'),
        },
        {
          path: '/tools/ulid-generator',
          name: 'ulid-generator',
          component: () => import('../views/tools/UlidGeneratorView.vue'),
        },
        {
          path: '/tools/hash-text',
          name: 'hash-text',
          component: () => import('../views/tools/HashText/index.vue'),
        },
        {
          path: '/tools/json-formatter',
          name: 'json-formatter',
          component: () => import('../views/tools/JsonFormatter/index.vue'),
        },
        {
          path: '/tools/code-generator',
          name: 'code-generator',
          component: () => import('../views/tools/CodeGenerator/index.vue'),
        },
        {
          path: '/tools/json-query',
          name: 'json-query',
          component: () => import('../views/tools/JsonQuery/index.vue'),
        },
        {
          path: '/tools/json-diff',
          name: 'json-diff',
          component: () => import('../views/tools/JsonDiff/index.vue'),
        },
        {
          path: '/tools/json-visualizer',
          name: 'json-visualizer',
          component: () => import('../views/tools/JsonVisualizer/index.vue'),
        },
        {
          path: '/tools/transcoding',
          name: 'transcoding',
          component: () => import('../views/tools/Transcoding/index.vue'),
        },
        {
          path: '/tools/certificate-encoding-converter',
          name: 'certificate-encoding-converter',
          component: () => import('../views/tools/CertificateEncodingConverter/index.vue'),
        },
        {
          path: '/tools/certificate-parser',
          name: 'certificate-parser',
          component: () => import('../views/tools/CertificateParser/index.vue'),
        },
        {
          path: '/tools/binary-viewer',
          name: 'binary-viewer',
          component: () => import('../views/tools/BinaryViewer/index.vue'),
        },
        {
          path: '/tools/certificate-viewer',
          name: 'certificate-viewer',
          component: () => import('../views/tools/CertificateViewer/index.vue'),
        },
        {
          path: '/tools/certificate-gm-check',
          name: 'certificate-gm-check',
          component: () => import('../views/tools/CertificateGmCheck/index.vue'),
        },
        {
          path: '/tools/p7b',
          name: 'p7b',
          component: () => import('../views/tools/P7bBuilder/index.vue'),
        },
        {
          path: '/tools/sm2-tool',
          name: 'sm2-tool',
          component: () => import('../views/tools/Sm2Tool/index.vue'),
        },
        {
          path: '/tools/sm2-encrypt',
          name: 'sm2-encrypt',
          component: () => import('../views/tools/Sm2Encrypt/index.vue'),
        },
        {
          path: '/tools/sm2-sign',
          name: 'sm2-sign',
          component: () => import('../views/tools/Sm2Sign/index.vue'),
        },
        {
          path: '/tools/sm4-tool',
          name: 'sm4-tool',
          component: () => import('../views/tools/Sm4Tool/index.vue'),
        },
        {
          path: '/tools/digital-envelope',
          name: 'digital-envelope',
          component: () => import('../views/tools/DigitalEnvelope/index.vue'),
        },
        {
          path: '/tools/format-converter',
          name: 'format-converter',
          component: () => import('../views/tools/FormatConverter/index.vue'),
        },
        {
          path: '/tools/yaml-toml-editor',
          name: 'yaml-toml-editor',
          component: () => import('../views/tools/YamlTomlEditor/index.vue'),
        },
        {
          path: '/tools/csv-advanced',
          name: 'csv-advanced',
          component: () => import('../views/tools/CsvAdvanced/index.vue'),
        },
        {
          path: '/:pathMatch(.*)*',
          name: 'not-found',
          redirect: '/',
        },
      ],
    },
  ],
  scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition) {
      return savedPosition
    }
    return { top: 0 }
  },
})

router.afterEach((to) => {
  const tool = getToolByPath(to.path)
  const appTitle = i18n.global.t('home.title')
  if (tool) {
    recordRecentTool(tool.key)
    const titleKey = `${tool.i18nKey}.title`
    const toolTitle = i18n.global.te(titleKey) ? i18n.global.t(titleKey) : tool.label
    if (typeof document !== 'undefined') {
      document.title = `${toolTitle} - ${appTitle}`
    }
  } else if (typeof document !== 'undefined') {
    document.title = `${appTitle} - ${i18n.global.t('home.slogan')}`
  }
})

export default router
