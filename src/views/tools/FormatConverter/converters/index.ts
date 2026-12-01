import type { FormatType, ConversionResult, Converter } from '../types'
import { jsonConverter } from './jsonConverter'
import { yamlConverter } from './yamlConverter'
import { tomlConverter } from './tomlConverter'
import { xmlConverter } from './xmlConverter'
import { csvConverter } from './csvConverter'
import { iniConverter } from './iniConverter'
import { propertiesConverter } from './propertiesConverter'

export const converters: Record<FormatType, Converter> = {
  json: jsonConverter,
  yaml: yamlConverter,
  toml: tomlConverter,
  xml: xmlConverter,
  csv: csvConverter,
  ini: iniConverter,
  properties: propertiesConverter
}

/**
 * 在两种格式之间转换数据（即使源格式与目标格式相同，也执行解析校验与标准化输出）
 */
export function convertFormat(
  input: string,
  fromFormat: FormatType,
  toFormat: FormatType,
  options?: any
): ConversionResult {
  try {
    const trimmed = input.trim()
    if (!trimmed) {
      return {
        success: false,
        data: '',
        error: 'Input is empty'
      }
    }

    const fromConverter = converters[fromFormat]
    if (!fromConverter) {
      return {
        success: false,
        data: '',
        error: `Unsupported source format: ${fromFormat.toUpperCase()}`
      }
    }

    let intermediateData: any
    try {
      intermediateData = fromConverter.parse(trimmed)
    } catch (error) {
      return {
        success: false,
        data: '',
        error: `${fromFormat.toUpperCase()} parse error: ${(error as Error).message}`
      }
    }

    const toConverter = converters[toFormat]
    if (!toConverter) {
      return {
        success: false,
        data: '',
        error: `Unsupported target format: ${toFormat.toUpperCase()}`
      }
    }

    try {
      const converterOptions = {
        ...(toConverter.getOptions?.() || {}),
        ...(options || {})
      }
      const output = toConverter.stringify(intermediateData, converterOptions)
      return {
        success: true,
        data: output
      }
    } catch (error) {
      return {
        success: false,
        data: '',
        error: `${toFormat.toUpperCase()} stringify error: ${(error as Error).message}`
      }
    }
  } catch (error) {
    return {
      success: false,
      data: '',
      error: (error as Error).message
    }
  }
}

/**
 * 验证输入格式
 */
export function validateFormat(input: string, format: FormatType): boolean {
  const converter = converters[format]
  if (!converter) {
    return false
  }
  return converter.validate(input.trim())
}

/**
 * 格式化输入（解析校验并重新序列化，不短路同格式）
 */
export function formatInput(
  input: string,
  format: FormatType,
  options?: any
): ConversionResult {
  const converter = converters[format]
  if (!converter) {
    return {
      success: false,
      data: '',
      error: `Unsupported format: ${format.toUpperCase()}`
    }
  }

  const trimmed = input.trim()
  if (!trimmed) {
    return {
      success: false,
      data: '',
      error: 'Input is empty'
    }
  }

  try {
    const parsed = converter.parse(trimmed)
    const converterOptions = {
      ...(converter.getOptions?.() || {}),
      ...(options || {})
    }
    const formatted = converter.stringify(parsed, converterOptions)
    return {
      success: true,
      data: formatted
    }
  } catch (error) {
    return {
      success: false,
      data: '',
      error: (error as Error).message
    }
  }
}
