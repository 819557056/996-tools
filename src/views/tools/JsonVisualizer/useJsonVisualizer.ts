import { ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useResizeObserver } from '@vueuse/core'
import { storeToRefs } from 'pinia'
import { useToast } from '@/composables/useToast'
import { useThemeStore } from '@/stores/theme'
import JSON5 from 'json5'
import * as echarts from 'echarts/core'
import { TreeChart, GraphChart, SunburstChart } from 'echarts/charts'
import { TooltipComponent, LegendComponent } from 'echarts/components'
import { LabelLayout } from 'echarts/features'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsOption } from 'echarts'

echarts.use([
  TreeChart,
  GraphChart,
  SunburstChart,
  TooltipComponent,
  LegendComponent,
  LabelLayout,
  CanvasRenderer,
])

export type VisualizationType = 'tree' | 'graph' | 'sunburst'

const MAX_NODES = 1500

export function useJsonVisualizer() {
  const { locale } = useI18n()
  const { toast } = useToast()
  const themeStore = useThemeStore()
  const { actualTheme } = storeToRefs(themeStore)
  const tr = (zh: string, en: string) => (locale.value.startsWith('zh') ? zh : en)

  const inputJson = ref('')
  const error = ref('')
  const visualizationType = ref<VisualizationType>('tree')
  const chartInstance = shallowRef<echarts.EChartsType | null>(null)
  const chartContainer = ref<HTMLElement | null>(null)
  const hasRenderedChart = ref(false)

  useResizeObserver(chartContainer, () => {
    chartInstance.value?.resize()
  })

  watch(actualTheme, () => {
    if (hasRenderedChart.value && inputJson.value.trim()) {
      visualize({ silent: true })
    }
  })

  watch(visualizationType, () => {
    if (hasRenderedChart.value && inputJson.value.trim()) {
      visualize({ silent: true })
    }
  })

  function validateAndParse() {
    if (!inputJson.value.trim()) {
      throw new Error(tr('请输入 JSON 数据', 'Please enter JSON data'))
    }
    try {
      return JSON5.parse(inputJson.value)
    } catch (e) {
      const msg = (e as Error).message
      throw new Error(`${tr('JSON 解析错误', 'JSON parse error')}: ${msg}`)
    }
  }

  function jsonToTreeData(
    obj: any,
    name = 'root',
    state = { count: 0, truncated: false }
  ): any {
    if (state.count >= MAX_NODES) {
      state.truncated = true
      return null
    }
    state.count++

    if (obj === null) {
      return { name: `${name}: null`, value: 'null' }
    }

    if (Array.isArray(obj)) {
      const children: any[] = []
      for (let i = 0; i < obj.length; i++) {
        const child = jsonToTreeData(obj[i], `[${i}]`, state)
        if (!child) break
        children.push(child)
      }
      return {
        name: `${name} [${obj.length}]`,
        children
      }
    }

    if (typeof obj === 'object') {
      const keys = Object.keys(obj)
      const children: any[] = []
      for (const key of keys) {
        const child = jsonToTreeData(obj[key], key, state)
        if (!child) break
        children.push(child)
      }
      return {
        name: `${name} {${keys.length}}`,
        children
      }
    }

    const valueStr = typeof obj === 'string' ? `"${obj}"` : String(obj)
    return {
      name: `${name}: ${valueStr}`,
      value: valueStr
    }
  }

  function jsonToGraphData(
    obj: any,
    name = 'root'
  ): { nodes: any[]; links: any[]; truncated: boolean } {
    const nodes: any[] = []
    const links: any[] = []
    let nodeIdCounter = 0
    let truncated = false

    function traverse(
      currentObj: any,
      currentName: string,
      parentId: string | null,
      currentDepth: number
    ) {
      if (nodes.length >= MAX_NODES) {
        truncated = true
        return
      }

      const nodeId = `node_${nodeIdCounter++}`

      if (currentObj === null) {
        nodes.push({
          id: nodeId,
          name: `${currentName}: null`,
          symbolSize: 20,
          category: currentDepth,
          itemStyle: { color: '#9ca3af' }
        })
        if (parentId) links.push({ source: parentId, target: nodeId })
        return
      }

      if (Array.isArray(currentObj)) {
        nodes.push({
          id: nodeId,
          name: `${currentName} [${currentObj.length}]`,
          symbolSize: Math.min(56, 20 + currentObj.length * 2),
          category: currentDepth,
          itemStyle: { color: '#5470c6' }
        })
        if (parentId) links.push({ source: parentId, target: nodeId })

        for (let i = 0; i < currentObj.length; i++) {
          if (nodes.length >= MAX_NODES) {
            truncated = true
            break
          }
          traverse(currentObj[i], `[${i}]`, nodeId, currentDepth + 1)
        }
        return
      }

      if (typeof currentObj === 'object') {
        const keys = Object.keys(currentObj)
        nodes.push({
          id: nodeId,
          name: `${currentName} {${keys.length}}`,
          symbolSize: Math.min(56, 20 + keys.length * 2),
          category: currentDepth,
          itemStyle: { color: '#91cc75' }
        })
        if (parentId) links.push({ source: parentId, target: nodeId })

        for (const key of keys) {
          if (nodes.length >= MAX_NODES) {
            truncated = true
            break
          }
          traverse(currentObj[key], key, nodeId, currentDepth + 1)
        }
        return
      }

      const valueStr =
        typeof currentObj === 'string' ? `"${currentObj}"` : String(currentObj)
      const displayName =
        currentName.length + valueStr.length > 30
          ? `${currentName}: ${valueStr.substring(0, 20)}...`
          : `${currentName}: ${valueStr}`

      nodes.push({
        id: nodeId,
        name: displayName,
        symbolSize: 15,
        category: currentDepth,
        itemStyle: { color: '#fac858' }
      })
      if (parentId) links.push({ source: parentId, target: nodeId })
    }

    traverse(obj, name, null, 0)
    return { nodes, links, truncated }
  }

  function jsonToSunburstData(
    obj: any,
    name = 'root',
    state = { count: 0, truncated: false }
  ): any {
    if (state.count >= MAX_NODES) {
      state.truncated = true
      return null
    }
    state.count++

    if (obj === null) {
      return { name: `${name}: null`, value: 1 }
    }

    if (Array.isArray(obj)) {
      if (obj.length === 0) {
        return { name: `${name} []`, value: 1 }
      }
      const children: any[] = []
      for (let i = 0; i < obj.length; i++) {
        const child = jsonToSunburstData(obj[i], `[${i}]`, state)
        if (!child) break
        children.push(child)
      }
      return children.length > 0
        ? { name: `${name} [${obj.length}]`, children }
        : { name: `${name} [${obj.length}]`, value: 1 }
    }

    if (typeof obj === 'object') {
      const keys = Object.keys(obj)
      if (keys.length === 0) {
        return { name: `${name} {}`, value: 1 }
      }
      const children: any[] = []
      for (const key of keys) {
        const child = jsonToSunburstData(obj[key], key, state)
        if (!child) break
        children.push(child)
      }
      return children.length > 0
        ? { name: `${name} {${keys.length}}`, children }
        : { name: `${name} {${keys.length}}`, value: 1 }
    }

    const valueStr = typeof obj === 'string' ? `"${obj}"` : String(obj)
    return {
      name: `${name}: ${valueStr}`,
      value: 1
    }
  }

  function getTreeOption(
    data: any,
    isDark: boolean
  ): { option: EChartsOption; truncated: boolean } {
    const state = { count: 0, truncated: false }
    const treeRoot = jsonToTreeData(data, 'root', state)
    const labelColor = isDark ? '#e4e4e7' : '#18181b'

    return {
      truncated: state.truncated,
      option: {
        backgroundColor: 'transparent',
        tooltip: {
          trigger: 'item',
          triggerOn: 'mousemove'
        },
        series: [
          {
            type: 'tree',
            data: treeRoot ? [treeRoot] : [],
            top: '5%',
            left: '12%',
            bottom: '5%',
            right: '22%',
            symbolSize: 8,
            lineStyle: {
              color: isDark ? '#52525b' : '#cbd5e1',
              width: 1.5
            },
            label: {
              position: 'left',
              verticalAlign: 'middle',
              align: 'right',
              fontSize: 12,
              color: labelColor
            },
            leaves: {
              label: {
                position: 'right',
                verticalAlign: 'middle',
                align: 'left',
                color: labelColor
              }
            },
            emphasis: {
              focus: 'descendant'
            },
            expandAndCollapse: true,
            animationDuration: 450,
            animationDurationUpdate: 600,
            initialTreeDepth: 3
          }
        ]
      }
    }
  }

  function getGraphOption(
    data: any,
    isDark: boolean
  ): { option: EChartsOption; truncated: boolean } {
    const { nodes, links, truncated } = jsonToGraphData(data, 'root')
    const maxDepth = nodes.length > 0 ? Math.max(...nodes.map((n) => n.category || 0)) : 0
    const categories = Array.from({ length: maxDepth + 1 }, (_, i) => ({
      name: `L${i}`
    }))

    return {
      truncated,
      option: {
        backgroundColor: 'transparent',
        tooltip: {},
        legend: [
          {
            data: categories.map((c) => c.name),
            orient: 'vertical',
            right: 10,
            top: 'center',
            textStyle: {
              color: isDark ? '#d4d4d8' : '#3f3f46'
            }
          }
        ],
        series: [
          {
            type: 'graph',
            layout: 'force',
            data: nodes,
            links,
            categories,
            roam: true,
            label: {
              show: nodes.length <= 200,
              position: 'right',
              formatter: '{b}',
              color: isDark ? '#e4e4e7' : '#18181b'
            },
            lineStyle: {
              color: isDark ? '#52525b' : '#94a3b8',
              opacity: 0.7
            },
            labelLayout: {
              hideOverlap: true
            },
            emphasis: {
              focus: 'adjacency',
              label: {
                show: true
              }
            },
            force: {
              repulsion: 200,
              gravity: 0.1,
              edgeLength: [50, 100],
              layoutAnimation: nodes.length <= 400
            }
          }
        ]
      }
    }
  }

  function getSunburstOption(
    data: any,
    isDark: boolean
  ): { option: EChartsOption; truncated: boolean } {
    const state = { count: 0, truncated: false }
    const rootNode = jsonToSunburstData(data, 'root', state)
    const borderColor = isDark ? '#09090b' : '#ffffff'
    const labelColor = isDark ? '#f4f4f5' : '#18181b'

    return {
      truncated: state.truncated,
      option: {
        backgroundColor: 'transparent',
        tooltip: {
          trigger: 'item'
        },
        series: [
          {
            type: 'sunburst',
            data: rootNode ? [rootNode] : [],
            radius: [0, '90%'],
            label: {
              rotate: 'radial',
              fontSize: 11,
              color: labelColor
            },
            itemStyle: {
              borderRadius: 6,
              borderWidth: 2,
              borderColor
            },
            emphasis: {
              focus: 'ancestor'
            },
            levels: [
              {},
              {
                r0: '15%',
                r: '35%',
                itemStyle: { borderWidth: 2, borderColor },
                label: { rotate: 0, color: labelColor }
              },
              {
                r0: '35%',
                r: '70%',
                itemStyle: { borderColor },
                label: { align: 'right', color: labelColor }
              },
              {
                r0: '70%',
                r: '74%',
                label: {
                  position: 'outside',
                  padding: 3,
                  silent: false,
                  color: labelColor
                },
                itemStyle: { borderWidth: 3, borderColor }
              }
            ]
          }
        ]
      }
    }
  }

  function visualize(opts: { silent?: boolean } = {}) {
    error.value = ''

    try {
      const parsed = validateAndParse()

      if (!chartContainer.value) {
        throw new Error(tr('图表容器未初始化', 'Chart container is not mounted yet'))
      }

      if (chartInstance.value) {
        chartInstance.value.dispose()
      }

      const isDark = actualTheme.value === 'dark'
      chartInstance.value = echarts.init(
        chartContainer.value,
        isDark ? 'dark' : undefined
      )

      let built: { option: EChartsOption; truncated: boolean }
      switch (visualizationType.value) {
        case 'graph':
          built = getGraphOption(parsed, isDark)
          break
        case 'sunburst':
          built = getSunburstOption(parsed, isDark)
          break
        case 'tree':
        default:
          built = getTreeOption(parsed, isDark)
          break
      }

      chartInstance.value.setOption(built.option)
      hasRenderedChart.value = true

      if (built.truncated) {
        toast({
          title: tr(
            `节点数超过 ${MAX_NODES}，已自动截断展示`,
            `Truncated at ${MAX_NODES} nodes for smooth performance`
          ),
          variant: 'warning',
          duration: 3000
        })
      } else if (!opts.silent) {
        toast({
          title: tr('可视化生成成功', 'Visualization rendered'),
          variant: 'success',
          duration: 2000
        })
      }
    } catch (e) {
      error.value = (e as Error).message
    }
  }

  function exportImage() {
    if (!chartInstance.value || !hasRenderedChart.value) {
      toast({
        title: tr('请先生成可视化图表', 'Please generate a visualization first'),
        variant: 'warning',
        duration: 2000
      })
      return
    }

    const isDark = actualTheme.value === 'dark'
    const url = chartInstance.value.getDataURL({
      type: 'png',
      pixelRatio: 2,
      backgroundColor: isDark ? '#09090b' : '#ffffff'
    })

    const link = document.createElement('a')
    link.download = `json-${visualizationType.value}-${Date.now()}.png`
    link.href = url
    link.click()

    toast({
      title: tr('图片已导出', 'PNG image exported'),
      variant: 'success',
      duration: 2000
    })
  }

  function loadExample() {
    inputJson.value = `{
  "company": "Tech Corp",
  "employees": [
    {
      "id": 1,
      "name": "Alice",
      "position": "CEO",
      "department": "Management",
      "salary": 150000
    },
    {
      "id": 2,
      "name": "Bob",
      "position": "CTO",
      "department": "Engineering",
      "salary": 140000,
      "reports": [
        {
          "id": 3,
          "name": "Charlie",
          "position": "Senior Developer"
        },
        {
          "id": 4,
          "name": "Diana",
          "position": "DevOps Engineer"
        }
      ]
    }
  ],
  "locations": ["New York", "San Francisco"],
  "founded": 2015,
  "isPublic": false
}`
    visualize()
  }

  function clear() {
    inputJson.value = ''
    error.value = ''
    hasRenderedChart.value = false
    if (chartInstance.value) {
      chartInstance.value.clear()
    }
  }

  function initChart(container: HTMLElement) {
    chartContainer.value = container
  }

  function dispose() {
    hasRenderedChart.value = false
    if (chartInstance.value) {
      chartInstance.value.dispose()
      chartInstance.value = null
    }
  }

  return {
    inputJson,
    error,
    visualizationType,
    hasRenderedChart,
    visualize,
    exportImage,
    loadExample,
    clear,
    initChart,
    dispose
  }
}
