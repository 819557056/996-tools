// Public demonstration structures; no private keys are bundled.
export interface Asn1Sample {
  id: string
  label: string
  name: string
  format: 'pem' | 'hex'
  text: string
}

export const samples: readonly Asn1Sample[] = [
  {
    id: 'rsa',
    label: 'X.509 证书',
    name: 'example-rsa.pem',
    format: 'pem',
    text: '-----BEGIN CERTIFICATE-----\nMIIEBTCCAu+gAwIBAgIUOC+Iisdyz9AP9rvVTgxGsUkcdWIwCwYJKoZIhvcNAQEL\nMEQxGDAWBgNVBAMMD1JTQTIwNDgtVGVzdC1DQTENMAsGA1UECwwEdGVzdDEMMAoG\nA1UECwwDeGNmMQswCQYDVQQGEwJjbjAeFw0yNjEwMjkwMzQ4NDNaFw0yNzEwMjkw\nMzQ4NDNaMHkxEjAQBgNVBAMMCWxvY2FsaG9zdDEgMB4GA1UECgwX5rWL6K+V5YWs\n5Y+4LOeglOWPkSvnu4QxEjAQBgNVBAsMCeW8gOWPkemDqDELMAkGA1UEBhMCQ04x\nDzANBgNVBAgMBua1meaxnzEPMA0GA1UEBwwG5p2t5beeMIIBIjANBgkqhkiG9w0B\nAQEFAAOCAQ8AMIIBCgKCAQEAwmVQ7ry7KfdUwEd5kBXaPHClGWEDyuQOOkq3EL01\nhJkdSrUhfAZJrpddksxLWoNRie9gJ+x9sMDLLgOW2QogLdK7y3XgpXE03WuMorD1\niP6Tya6d/YiMaofgA43q2DbOZ9EZyYgEIlGW1KJTgsUKHbmaTyrlecbTEXyqvkdy\nIJVKmfT2Zp2WfQyibnmVbDZEqygZBw5tYCNWlxCzTR56dpyiIdk1jL01fQh4ctSm\nl15C4HW77RkWSJx84kQFqIE3tTleJ1AEW46WSnbDftdYI4+eFPT5DhLd1/cr9vdG\nZ7h6UMvy62E8suS/NPTTVQqHn29eoVhz12z3spBV/ygLvwIDAQABo4G9MIG6MAwG\nA1UdEwEB/wQCMAAwDgYDVR0PAQH/BAQDAgWgMB0GA1UdDgQWBBSL4wUHvUSHqKAs\n1r7wAreb8YCkLzAfBgNVHSMEGDAWgBTr27M2OwJuTgrX7dSCavk6QM/WnDAdBgNV\nHSUEFjAUBggrBgEFBQcDAQYIKwYBBQUHAwIwOwYDVR0RBDQwMoIJbG9jYWxob3N0\ngg0qLmV4YW1wbGUuY29thwR/AAABhxAAAAAAAAAAAAAAAAAAAAABMAsGCSqGSIb3\nDQEBCwOCAQEAhRc4SN29Rtr8Gm7sBroi72B0CQFg1i7yDYRP1BzB7rQK+XSKUC/A\neWHMJmfCXOS5zReUQ6hGBIWOaGOc+2rM6wqKcBwNvC8jvvQuPRtsIFtUXFxZu4l7\ngvM/gnn6PW2uyibug1mVF/IpgW5IdCINkEkvevL4JLlVg/n+zYuCkdH9L4JuhYN6\nu8zKzgiCC3VMALrxP3+r8+7J/b8lzCGmXAujh/pLPHE6vIERZmZs5MCk0XCwofzs\nQ62N1VF99v0z4W0SzAl7PUtft9lxYutGiRW9zQw+TyywJLjUTG7Nua/MHseQVgJl\n1drFNkMWhGnbpMz9xLwu4xSTL0Vx07/8ig==\n-----END CERTIFICATE-----\n',
  },
  {
    id: 'sm2',
    label: '国密 SM2 证书',
    name: 'example-sm2.pem',
    format: 'pem',
    text: '-----BEGIN CERTIFICATE-----\nMIICeDCCAh+gAwIBAgIUIOJDvYWS0Fu4zAGFh/Gny6yQon8wCgYIKoEcz1UBg3Uw\nQDEUMBIGA1UEAwwLU00yLVRlc3QtQ0ExDTALBgNVBAsMBHRlc3QxDDAKBgNVBAsM\nA3hjZjELMAkGA1UEBhMCY24wHhcNMjYxMDI5MDM0ODQ0WhcNMjcxMDI5MDM0ODQ0\nWjB5MRIwEAYDVQQDDAlsb2NhbGhvc3QxIDAeBgNVBAoMF+a1i+ivleWFrOWPuCzn\noJTlj5Er57uEMRIwEAYDVQQLDAnlvIDlj5Hpg6gxCzAJBgNVBAYTAkNOMQ8wDQYD\nVQQIDAbmtZnmsZ8xDzANBgNVBAcMBuadreW3njBZMBMGByqGSM49AgEGCCqBHM9V\nAYItA0IABKXPl7ntmdm9CEJjXF6fM0RSjhOWgS9vof8PyzyxyZNl/f+EigJTa8TJ\nm5Ln3qGv+8sM0Sr4oM2c7GoSFnLciCqjgb0wgbowDAYDVR0TAQH/BAIwADAOBgNV\nHQ8BAf8EBAMCB4AwHQYDVR0OBBYEFCtNrw3ZIt6bh0hD4EiYXe4NY8fHMB8GA1Ud\nIwQYMBaAFNUZZJHy/HTAj7rh/rLsIoMyInjyMB0GA1UdJQQWMBQGCCsGAQUFBwMB\nBggrBgEFBQcDAjA7BgNVHREENDAygglsb2NhbGhvc3SCDSouZXhhbXBsZS5jb22H\nBH8AAAGHEAAAAAAAAAAAAAAAAAAAAAEwCgYIKoEcz1UBg3UDRwAwRAIgfq0n36rE\ngGbIKE3ecsW30O/g2bLwhSzFTmEN2aFWpD8CIH3VrVVXNpUxmFVfFi97hAn1OVFA\nZMKePoICY3glevBm\n-----END CERTIFICATE-----\n',
  },
  {
    id: 'csr',
    label: 'CSR 请求',
    name: 'example-csr.pem',
    format: 'pem',
    text: '-----BEGIN CERTIFICATE REQUEST-----\nMIIBMDCB2AIBADBEMQswCQYDVQQGEwJDTjEWMBQGA1UECgwNOTk2IFRvb2xzIExh\nYjEdMBsGA1UEAwwUYXBpLmV4YW1wbGUuaW50ZXJuYWwwWTATBgcqhkjOPQIBBggq\nhkjOPQMBBwNCAASp8uE3/XxRydh6YHe8bPGGKOO4kEiOTXW3jgjdfeawVuJQRVRy\nr2vBGlqaIX8uHOxAuflIPFrLYN8DH7Qxdd/poDIwMAYJKoZIhvcNAQkOMSMwITAf\nBgNVHREEGDAWghRhcGkuZXhhbXBsZS5pbnRlcm5hbDAKBggqhkjOPQQDAgNHADBE\nAiB3Yx9ytrPQuOrVnrIMqnTffoymJUsQKLyR7fTkaMzLhgIgVRFnoJWGmegEl1G5\n54RuExS7WB/Dy2NqYXHm5Gf6aL8=\n-----END CERTIFICATE REQUEST-----\n',
  },
  {
    id: 'cms',
    label: 'CMS / PKCS#7',
    name: 'example-cms.p7b',
    format: 'pem',
    text: '-----BEGIN PKCS7-----\nMEgGCSqGSIb3DQEHAqA7MDkCAQExDTALBglghkgBZQMEAgEwIwYJKoZIhvcNAQcB\noBYEFEhlbGxvIENNUyBTaWduZWREYXRhMQA=\n-----END PKCS7-----\n',
  },
  {
    id: 'spki',
    label: 'SPKI 公钥',
    name: 'example-ec-pub.pem',
    format: 'pem',
    text: '-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEqfLhN/18UcnYemB3vGzxhijjuJBI\njk11t44I3X3msFbiUEVUcq9rwRpamiF/LhzsQLn5SDxay2DfAx+0MXXf6Q==\n-----END PUBLIC KEY-----\n',
  },
  {
    id: 'simple',
    label: '基础 TLV',
    name: 'hello-asn1.hex',
    format: 'hex',
    text: '30 1B 02 01 2A 0C 0A 48 65 6C 6C 6F 20 41 53 4E 31 06 07 2A 86 48 CE 3D 02 01 01 01 FF',
  },
] as const
