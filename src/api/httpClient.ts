import axios, { type CreateAxiosDefaults } from 'axios'

// The API uses explicit identity and admin headers. Only the fetch adapter can
// omit same-origin cookies (withCredentials=false alone cannot do so in XHR).
export function createHttpClient(defaults: CreateAxiosDefaults) {
  return axios.create({ ...defaults, adapter: 'fetch', withCredentials: false, withXSRFToken: false })
}
