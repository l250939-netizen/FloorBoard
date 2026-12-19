import {z} from 'zod'
// Avoid Zod's optional dynamic-code probe in the sandboxed renderer.
z.config({jitless:true})
