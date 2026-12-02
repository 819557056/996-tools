import { oidEntries } from '../lib/oid-data';

export type IndustryType = 'standard' | 'tax' | 'customs';

export const DN_OID_SHORT_NAMES: Record<string, string> = {
    '2.5.4.3': 'CN',
    '2.5.4.6': 'C',
    '2.5.4.7': 'L',
    '2.5.4.8': 'ST',
    '2.5.4.10': 'O',
    '2.5.4.11': 'OU',
    '2.5.4.9': 'STREET',
    '2.5.4.5': 'SERIALNUMBER',
    '2.5.4.12': 'TITLE',
    '2.5.4.15': 'BUSINESSCATEGORY',
    '2.5.4.17': 'POSTALCODE',
    '2.5.4.4': 'SN',
    '2.5.4.42': 'GN',
    '2.5.4.97': 'ORGANIZATIONIDENTIFIER',
    '0.9.2342.19200300.100.1.1': 'UID',
    '0.9.2342.19200300.100.1.25': 'DC',
    '1.2.840.113549.1.9.1': 'E',
};

export const INDUSTRY_OPTIONS: { label: string; value: IndustryType }[] = [
    { label: '标准 (Standard)', value: 'standard' },
    { label: '税务 (Tax)', value: 'tax' },
    { label: '海关 (Customs)', value: 'customs' },
];

// 标准 OID 映射
export const STANDARD_OID_NAMES: Record<string, string> = {
    // 算法
    '1.2.840.113549.1.1.1': 'RSA',
    '1.2.840.113549.1.1.4': 'MD5withRSA',
    '1.2.840.113549.1.1.5': 'SHA1withRSA',
    '1.2.840.113549.1.1.10': 'RSASSA-PSS',
    '1.2.840.113549.1.1.11': 'SHA256withRSA',
    '1.2.840.113549.1.1.12': 'SHA384withRSA',
    '1.2.840.113549.1.1.13': 'SHA512withRSA',
    '1.2.840.113549.1.1.14': 'SHA224withRSA',
    '1.2.840.10045.2.1': 'EC Public Key',
    '1.2.840.10045.4.1': 'SHA1withECDSA',
    '1.2.840.10045.4.3.2': 'SHA256withECDSA',
    '1.2.840.10045.4.3.3': 'SHA384withECDSA',
    '1.2.840.10045.4.3.4': 'SHA512withECDSA',
    '1.3.101.112': 'Ed25519',
    '1.3.101.113': 'Ed448',
    '1.2.156.10197.1.301': 'SM2 (国密)',
    '1.2.156.10197.1.501': 'SM3withSM2 (国密)',

    // 常用名称 (DN)
    '2.5.4.3': '通用名称 (CN)',
    '2.5.4.4': '姓氏 (SN)',
    '2.5.4.5': '序列号 (SERIALNUMBER)',
    '2.5.4.6': '国家/地区 (C)',
    '2.5.4.7': '城市/地点 (L)',
    '2.5.4.8': '省/市/自治区 (ST)',
    '2.5.4.9': '街道地址 (STREET)',
    '2.5.4.10': '组织 (O)',
    '2.5.4.11': '组织单位 (OU)',
    '2.5.4.12': '头衔/职务 (TITLE)',
    '2.5.4.15': '业务类别 (Business Category)',
    '2.5.4.17': '邮政编码',
    '2.5.4.42': '名字 (GN)',
    '2.5.4.97': '组织标识符 (Organization Identifier)',
    '0.9.2342.19200300.100.1.1': '用户 ID (UID)',
    '0.9.2342.19200300.100.1.25': '域组件 (DC)',
    '1.2.840.113549.1.9.1': '电子邮件 (E)',
    '1.3.6.1.4.1.311.60.2.1.1': '管辖地-城市 (Jurisdiction L)',
    '1.3.6.1.4.1.311.60.2.1.2': '管辖地-省/州 (Jurisdiction ST)',
    '1.3.6.1.4.1.311.60.2.1.3': '管辖地-国家 (Jurisdiction C)',

    // X.509 扩展
    '2.5.29.14': '使用者密钥标识符 (Subject Key Identifier)',
    '2.5.29.15': '密钥用法 (Key Usage)',
    '2.5.29.16': '私钥使用期限 (Private Key Usage Period)',
    '2.5.29.17': '使用者可选名称 (Subject Alternative Name)',
    '2.5.29.18': '颁发者可选名称 (Issuer Alternative Name)',
    '2.5.29.19': '基本约束 (Basic Constraints)',
    '2.5.29.30': '名称约束 (Name Constraints)',
    '2.5.29.31': 'CRL 分发点 (CRL Distribution Points)',
    '2.5.29.32': '证书策略 (Certificate Policies)',
    '2.5.29.32.0': '任意策略 (Any Policy)',
    '2.5.29.33': '策略映射 (Policy Mappings)',
    '2.5.29.35': '授权密钥标识符 (Authority Key Identifier)',
    '2.5.29.36': '策略约束 (Policy Constraints)',
    '2.5.29.37': '增强密钥用法 (Extended Key Usage)',
    '2.5.29.37.0': '任意增强密钥用法 (Any Extended Key Usage)',
    '2.5.29.46': '最新增量 CRL (Freshest CRL)',
    '2.5.29.54': '禁止任意策略 (Inhibit Any Policy)',
    '1.3.6.1.5.5.7.1.1': '授权信息访问 (Authority Info Access)',
    '1.3.6.1.5.5.7.1.3': '合格证书声明 (QC Statements)',
    '1.3.6.1.5.5.7.1.11': '主体信息访问 (Subject Info Access)',
    '1.3.6.1.5.5.7.1.24': 'TLS 特性 (TLS Feature / OCSP Must-Staple)',
    '1.3.6.1.5.5.7.48.1': 'OCSP 在线证书状态协议',
    '1.3.6.1.5.5.7.48.2': 'CA 签发者证书 (CA Issuers)',
    '1.3.6.1.5.5.7.48.5': 'CA 证书存储库 (CA Repository)',
    '1.3.6.1.5.5.7.48.1.5': 'OCSP 不检查吊销 (OCSP No Check)',

    // GM/T 0015 国密实体标识标准扩展 OID
    '1.2.156.10260.4.1.1': '个人身份标识码 (IdentifyCardNumber)',
    '1.2.156.10260.4.1.1.1': '个人居民身份证号码 (residenterCardNumber)',
    '1.2.156.10260.4.1.1.2': '个人护照号码 (passportNumber)',
    '1.2.156.10260.4.1.2': '个人社会保险号 (InsuranceNumber)',
    '1.2.156.10260.4.1.3': '企业工商注册号 (ICRegistrationNumber)',
    '1.2.156.10260.4.1.4': '企业组织机构代码 (OrganizationCode)',
    '1.2.156.10260.4.1.5': '企业税号 (TaxationNumber)',
    '1.2.156.10260.4.4': '统一社会信用代码 (UniformSocialCreditIdentifier)',
    '1.3.6.1.5.5.7.2.1': '证书策略声明 URI (CPS)',
    '1.3.6.1.5.5.7.2.2': '用户通知 (User Notice)',
    '1.3.6.1.4.1.11129.2.4.2': 'SCT 列表 (Signed Certificate Timestamp List)',
    '1.3.6.1.4.1.11129.2.4.3': 'CT 预证书毒丸扩展 (CT Precertificate Poison)',
    '2.16.840.1.113730.1.1': 'Netscape 证书类型 (Netscape Cert Type)',
    '2.16.840.1.113730.1.13': 'Netscape 注释 (Netscape Comment)',
    '1.3.6.1.4.1.311.20.2': 'Microsoft 证书模板名称',
    '1.3.6.1.4.1.311.20.2.3': '用户主体名称 (UPN)',
    '1.3.6.1.4.1.311.21.7': 'Microsoft 证书模板信息',
    '1.3.6.1.4.1.311.21.10': 'Microsoft 应用程序策略',

    // CA/B Forum 策略 OID
    '2.23.140.1.2.1': '域名验证 (DV / Domain Validated)',
    '2.23.140.1.2.2': '组织验证 (OV / Organization Validated)',
    '2.23.140.1.2.3': '个人验证 (IV / Individual Validated)',
    '2.23.140.1.1': '扩展验证 (EV / Extended Validation)',

    // 增强密钥用法
    '1.3.6.1.5.5.7.3.1': '服务器身份验证 (serverAuth)',
    '1.3.6.1.5.5.7.3.2': '客户端身份验证 (clientAuth)',
    '1.3.6.1.5.5.7.3.3': '代码签名 (codeSigning)',
    '1.3.6.1.5.5.7.3.4': '电子邮件保护 (emailProtection)',
    '1.3.6.1.5.5.7.3.8': '时间戳 (timeStamping)',
    '1.3.6.1.5.5.7.3.9': 'OCSP 签名 (OCSPSigning)',
    '1.3.6.1.4.1.311.10.3.12': 'Microsoft 文档签名',
    '1.2.840.113583.1.1.5': 'Adobe PDF 文档签名',
};

// 税务行业扩展 OID 映射 (示例)
export const TAX_OID_MAP: Record<string, string> = {
    // 假设的税务专用 OID
    '1.2.156.10197.6.1.4.2.1': '税务登记号',
    '1.2.156.10197.6.1.4.2.2': '纳税人识别号',
    '1.2.156.10197.6.1.4.2.3': '税务机关代码',
    '1.2.156.10197.6.1.4.2.4': '税务人员代码',
};

// 海关行业扩展 OID 映射 (示例)
export const CUSTOMS_OID_MAP: Record<string, string> = {
    // 假设的海关专用 OID
    '1.2.156.10197.6.1.4.3.1': '海关代码',
    '1.2.156.10197.6.1.4.3.2': '电子口岸卡号',
    '1.2.156.10197.6.1.4.3.3': '报关员证号',
    '1.2.156.10197.6.1.4.3.4': '企业海关编码',
};

export const INDUSTRY_OID_MAPS: Record<IndustryType, Record<string, string>> = {
    standard: {},
    tax: TAX_OID_MAP,
    customs: CUSTOMS_OID_MAP,
};

const OID_DATA_MAP = new Map(oidEntries.map((entry) => [entry.oid, entry]));

export interface OidMetadata {
    oid: string;
    name: string;
    description?: string;
    known: boolean;
}

export function getOidMetadata(oid: string, industry: IndustryType = 'standard'): OidMetadata {
    const industryName = INDUSTRY_OID_MAPS[industry]?.[oid];
    const catalogEntry = OID_DATA_MAP.get(oid);

    if (industryName) {
        return {
            oid,
            name: industryName,
            description: catalogEntry?.description,
            known: true,
        };
    }

    if (STANDARD_OID_NAMES[oid]) {
        return {
            oid,
            name: STANDARD_OID_NAMES[oid],
            description: catalogEntry?.description,
            known: true,
        };
    }

    if (catalogEntry) {
        return {
            oid,
            name: catalogEntry.description
                ? `${catalogEntry.description} (${catalogEntry.name})`
                : catalogEntry.name,
            description: catalogEntry.description,
            known: true,
        };
    }

    return {
        oid,
        name: oid,
        known: false,
    };
}
